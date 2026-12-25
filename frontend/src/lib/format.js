export const STATUS_FLOW = ['received', 'printing', 'ready', 'picked_up']

export const STATUS_LABEL = {
  received: 'Received',
  printing: 'Printing',
  ready: 'Ready',
  picked_up: 'Picked up',
  cancelled: 'Cancelled',
}

export const STATUS_ORDER = [
  'received',
  'printing',
  'ready',
  'picked_up',
  'cancelled',
]

export const rupee = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0'
  return `₹${n.toFixed(2).replace(/\.00$/, '')}`
}

export const statusIndex = (status) => {
  const i = STATUS_FLOW.indexOf(status)
  return i === -1 ? -1 : i
}

export const statusLabel = (status) => STATUS_LABEL[status] || status || 'Received'

export const formatDistance = (km) => {
  const n = Number(km)
  if (!Number.isFinite(n)) return null
  if (n < 1) return `${Math.round(n * 1000)} m`
  return `${n.toFixed(1)} km`
}

export const formatDate = (value) => {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export const roleLabel = (role) => {
  if (role === 'owner') return 'Shop owner'
  if (role === 'admin') return 'Admin'
  return 'Customer'
}

export const fileSize = (bytes) => {
  if (!Number.isFinite(bytes)) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export const rateFor = (priceList, { size, color, dbl }) => {
  if (!priceList) return 0
  const base =
    size === 'A3'
      ? Number(priceList.a3_per_page)
      : color
      ? Number(priceList.color_per_page)
      : Number(priceList.bw_per_page)
  const extra = dbl ? Number(priceList.double_side_extra) : 0
  return (Number.isFinite(base) ? base : 0) + (Number.isFinite(extra) ? extra : 0)
}

export const totalFor = (priceList, draft) => {
  const pages = Number(draft.pages)
  const copies = Number(draft.copies)
  if (!priceList || !Number.isFinite(pages) || pages <= 0 || !Number.isFinite(copies)) {
    return null
  }
  return pages * copies * rateFor(priceList, draft)
}
