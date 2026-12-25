export default function EmptyState({ icon = '📭', title, text, action }) {
  return (
    <div className="card" style={{ textAlign: 'center', padding: 'var(--s5) var(--s3)' }}>
      <div style={{ fontSize: '2.4rem', lineHeight: 1 }} aria-hidden="true">
        {icon}
      </div>
      <h3 style={{ marginTop: 'var(--s2)' }}>{title}</h3>
      {text && (
        <p
          className="mut"
          style={{ marginTop: 'var(--s1)', maxWidth: '46ch', marginInline: 'auto' }}
        >
          {text}
        </p>
      )}
      {action && (
        <div
          style={{
            marginTop: 'var(--s3)',
            display: 'flex',
            justifyContent: 'center',
            gap: 'var(--s2)',
            flexWrap: 'wrap',
          }}
        >
          {action}
        </div>
      )}
    </div>
  )
}
