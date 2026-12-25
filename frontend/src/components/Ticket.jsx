export default function Ticket({
  shopName = 'PrettyPrint',
  token = '17',
  pickup,
  chips,
  progress,
  note,
  action,
  className = '',
  style,
}) {
  return (
    <div
      className={`ticket ${className}`.trim()}
      style={style}
      aria-label={`Pickup token ${token}`}
    >
      <div className="top">
        <span>{shopName}</span>
        <span>Token</span>
      </div>
      <div className="num">#{token}</div>
      <div className="bd">
        {chips && <div className="row">{chips}</div>}
        {pickup}
        {typeof progress === 'number' && (
          <div
            className="bar"
            role="img"
            aria-label={`${progress} percent done`}
          >
            <i style={{ width: `${progress}%` }} />
          </div>
        )}
        {note && <p className="mut">{note}</p>}
        {action}
      </div>
    </div>
  )
}
