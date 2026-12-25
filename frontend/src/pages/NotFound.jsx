import Button from '../components/Button'

export default function NotFound() {
  return (
    <div className="wrap" style={{ padding: 'var(--s6) 0', textAlign: 'center' }}>
      <div
        style={{
          fontSize: 'clamp(4rem, 18vw, 10rem)',
          fontWeight: 700,
          letterSpacing: '-0.06em',
          lineHeight: 1,
          color: 'var(--vio)',
          textShadow: '0.035em 0.035em 0 var(--lem)',
        }}
        aria-hidden="true"
      >
        404
      </div>
      <h1 style={{ fontSize: 'clamp(2rem, 5vw, 3rem)', marginTop: 'var(--s2)' }}>
        This page slipped off the tray
      </h1>
      <p
        className="mut"
        style={{ marginTop: 'var(--s2)', maxWidth: '42ch', marginInline: 'auto' }}
      >
        The link may be old, or the page moved. Head back home or find a print
        shop near you.
      </p>
      <div
        className="row"
        style={{ justifyContent: 'center', marginTop: 'var(--s3)' }}
      >
        <Button variant="violet" to="/">
          Back home
        </Button>
        <Button variant="white" to="/shops">
          Find shops
        </Button>
      </div>
    </div>
  )
}
