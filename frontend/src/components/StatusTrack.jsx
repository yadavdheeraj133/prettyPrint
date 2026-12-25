import { STATUS_FLOW, statusIndex, statusLabel } from '../lib/format'

export default function StatusTrack({ status }) {
  const index = statusIndex(status)
  const cancelled = status === 'cancelled'

  return (
    <div className="track" role="img" aria-label={`Status: ${statusLabel(status)}`}>
      {STATUS_FLOW.map((step, i) => (
        <i key={step} className={!cancelled && i <= index ? 'on' : ''} />
      ))}
    </div>
  )
}
