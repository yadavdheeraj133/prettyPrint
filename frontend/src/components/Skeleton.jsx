export function Skeleton({
  width = '100%',
  height = 16,
  radius = 10,
  className = '',
  style,
}) {
  return (
    <div
      className={`sk ${className}`.trim()}
      style={{ width, height, borderRadius: radius, ...style }}
      aria-hidden="true"
    />
  )
}

export function ShopCardSkeleton() {
  return (
    <div className="card" aria-hidden="true">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1 }}>
          <Skeleton width="45%" height={22} />
          <Skeleton width="32%" height={14} style={{ marginTop: 12 }} />
          <div className="row" style={{ marginTop: 14 }}>
            <Skeleton width={90} height={26} radius={99} />
            <Skeleton width={80} height={26} radius={99} />
            <Skeleton width={84} height={26} radius={99} />
          </div>
        </div>
        <Skeleton width={112} height={46} radius={12} />
      </div>
    </div>
  )
}

export function OrderCardSkeleton() {
  return (
    <div className="card ord" aria-hidden="true">
      <Skeleton width={84} height={84} radius={18} />
      <div>
        <Skeleton width="42%" height={20} />
        <Skeleton width="30%" height={14} style={{ marginTop: 10 }} />
        <Skeleton width="100%" height={10} radius={99} style={{ marginTop: 18 }} />
        <div className="row" style={{ marginTop: 14 }}>
          <Skeleton width={90} height={26} radius={99} />
          <Skeleton width={72} height={26} radius={99} />
        </div>
      </div>
    </div>
  )
}

export function JobCardSkeleton() {
  return (
    <div className="card job" aria-hidden="true">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <Skeleton width={56} height={28} />
        <Skeleton width={64} height={26} radius={99} />
      </div>
      <Skeleton width="72%" height={16} style={{ marginTop: 14 }} />
      <Skeleton width="88%" height={14} style={{ marginTop: 10 }} />
      <Skeleton width={124} height={36} radius={12} style={{ marginTop: 18 }} />
    </div>
  )
}

export default Skeleton
