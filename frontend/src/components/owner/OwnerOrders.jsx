import { useCallback, useEffect, useState } from 'react'
import { hideFinishedShopOrders, hideSelectedShopOrders, listOrders } from '../../api/orders'
import { getPayment } from '../../api/payments'
import Button from '../Button'
import Chip from '../Chip'
import EmptyState from '../EmptyState'
import Input from '../Input'
import Select from '../Select'
import { useToast } from '../Toast'
import { formatDate, rupee, statusLabel } from '../../lib/format'

async function loadPaymentMap(orders) {
  const entries = await Promise.all(
    orders.map(async (order) => {
      try {
        return [String(order.id), await getPayment(order.id)]
      } catch {
        return [String(order.id), null]
      }
    })
  )
  return Object.fromEntries(entries)
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'received', label: 'Received' },
  { value: 'printing', label: 'Printing' },
  { value: 'ready', label: 'Ready' },
  { value: 'picked_up', label: 'Picked up' },
  { value: 'cancelled', label: 'Cancelled' },
]

const STATUS_COLOR = {
  received: 'o',
  printing: 'v',
  ready: 'm',
  picked_up: '',
  cancelled: 'p',
}

const isFinishedStatus = (status) => status === 'picked_up' || status === 'cancelled'

export default function OwnerOrders({ shopId }) {
  const toast = useToast()
  const [orders, setOrders] = useState([])
  const [payments, setPayments] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [date, setDate] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [selectedIds, setSelectedIds] = useState(() => new Set())
  const [clearing, setClearing] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const limit = 20

  const load = useCallback(async () => {
    if (!shopId) return
    setLoading(true)
    setError('')
    try {
      const response = await listOrders({
        shop_id: shopId,
        status: status || undefined,
        date: date || undefined,
        search: search || undefined,
        page,
        limit,
        with_total: true,
      })
      const safe = Array.isArray(response) ? response : response?.orders || []
      const count = Number(response?.total) || 0
      setOrders(safe)
      setTotal(count)
      setSelectedIds(new Set())
      const totalPages = Math.max(1, Math.ceil(count / limit))
      if (page > totalPages) setPage(totalPages)
      setPayments(await loadPaymentMap(safe))
    } catch (err) {
      setError(err.message || 'Could not load orders')
    } finally {
      setLoading(false)
    }
  }, [shopId, status, date, search, page])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  const handleSubmit = (e) => {
    e.preventDefault()
    setPage(1)
    setSearch(searchInput.trim())
  }

  const handleStatus = (value) => {
    setPage(1)
    setStatus(value)
  }

  const handleDate = (value) => {
    setPage(1)
    setDate(value)
  }

  const toggleSelect = (order) => {
    if (!isFinishedStatus(order.status)) return
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(order.id)) next.delete(order.id)
      else next.add(order.id)
      return next
    })
  }

  const handleClearSelected = async () => {
    const ids = orders
      .filter((order) => isFinishedStatus(order.status) && selectedIds.has(order.id))
      .map((order) => order.id)
    if (!ids.length || clearing) return
    setClearing('selected')
    try {
      await hideSelectedShopOrders(ids)
      setSelectedIds(new Set())
      await load()
      toast('Selected orders cleared')
    } catch (err) {
      toast(err.message || 'Could not clear selected orders')
    } finally {
      setClearing(null)
    }
  }

  const handleClearFinished = async () => {
    if (clearing) return
    setClearing('all')
    try {
      await hideFinishedShopOrders()
      setSelectedIds(new Set())
      await load()
      toast('Finished orders cleared')
    } catch (err) {
      toast(err.message || 'Could not clear finished orders')
    } finally {
      setClearing(null)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))
  const finishedOrders = orders.filter((order) => isFinishedStatus(order.status))
  const selectedCount = finishedOrders.filter((order) => selectedIds.has(order.id)).length

  return (
    <div>
      <div className="card" style={{ marginBottom: 'var(--s3)', padding: 'var(--s3)' }}>
        <form onSubmit={handleSubmit}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 'var(--s2)',
              alignItems: 'end',
            }}
          >
            <Select
              id="orders-status"
              label="Status"
              value={status}
              onChange={(e) => handleStatus(e.target.value)}
              options={STATUS_OPTIONS}
            />
            <Input
              id="orders-date"
              label="Date"
              type="date"
              value={date}
              onChange={(e) => handleDate(e.target.value)}
            />
            <Input
              id="orders-search"
              label="Search token"
              placeholder="e.g. 12"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <div className="row" style={{ marginBottom: 2 }}>
              <Button variant="violet" type="submit">
                Search
              </Button>
              <Button
                variant="white"
                onClick={() => {
                  setStatus('')
                  setDate('')
                  setSearchInput('')
                  setSearch('')
                  setPage(1)
                }}
              >
                Clear
              </Button>
            </div>
          </div>
        </form>
      </div>

      {loading && (
        <div className="card" aria-busy="true">
          <p className="mut">Loading orders…</p>
        </div>
      )}

      {!loading && error && (
        <EmptyState
          icon="📡"
          title="Could not load orders"
          text={error}
          action={
            <Button variant="violet" onClick={() => setReloadKey((k) => k + 1)}>
              Try again
            </Button>
          }
        />
      )}

      {!loading && !error && orders.length === 0 && (
        <EmptyState
          icon="🎟"
          title="No orders found"
          text="Try another status, date or token number."
        />
      )}

      {!loading && !error && orders.length > 0 && (
        <>
          <div className="card table-scroll" style={{ padding: 'var(--s2)' }}>
            <table className="owner-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>File</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Payment</th>
                  <th>Date</th>
                  <th aria-label="Select" />
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => {
                  const payment = payments[String(order.id)]
                  const paid = payment?.payment_status === 'paid'
                  const selectable = isFinishedStatus(order.status)
                  const selected = selectedIds.has(order.id)
                  return (
                    <tr key={order.id}>
                      <td>
                        <b>#{order.token_number}</b>
                      </td>
                      <td>
                        <b>{order.original_name || 'Document'}</b>
                        <div className="mut" style={{ fontSize: '0.85rem' }}>
                          {order.pages} pages · {order.copies} {Number(order.copies) === 1 ? 'copy' : 'copies'} ·{' '}
                          {order.paper_size}
                          {order.is_color ? ' · Colour' : ' · B/W'}
                          {order.is_double_sided ? ' · Double' : ''}
                        </div>
                      </td>
                      <td>{rupee(order.total_price)}</td>
                      <td>
                        <Chip color={STATUS_COLOR[order.status] || ''}>
                          {statusLabel(order.status)}
                        </Chip>
                      </td>
                      <td>
                        <Chip color={paid ? 'm' : 'p'}>{paid ? 'Paid' : 'Unpaid'}</Chip>
                        {payment?.transaction_id && (
                          <div className="mut" style={{ fontSize: '0.82rem', marginTop: 6 }}>
                            Txn: {payment.transaction_id}
                          </div>
                        )}
                      </td>
                      <td>{formatDate(order.created_at)}</td>
                      <td className="ord-select-cell">
                        <button
                          type="button"
                          className={`ord-select${selected ? ' on' : ''}`}
                          aria-label={`Select order ${order.token_number}`}
                          aria-pressed={selected}
                          disabled={!selectable || Boolean(clearing)}
                          title={!selectable ? 'Only finished orders can be cleared' : undefined}
                          onClick={() => toggleSelect(order)}
                        >
                          {selected && (
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M20 6 9 17l-5-5" />
                            </svg>
                          )}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', marginTop: 'var(--s3)' }}>
            <span className="mut">Page {page} of {totalPages}</span>
            <div className="row">
              <Button
                variant="white"
                size="small"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="white"
                size="small"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>

          {(selectedCount > 0 || finishedOrders.length > 0) && (
            <div className="ord-clear-bar">
              {selectedCount > 0 && (
                <>
                  <span className="mut">{selectedCount} selected</span>
                  <Button
                    variant="violet"
                    size="small"
                    disabled={Boolean(clearing)}
                    onClick={handleClearSelected}
                  >
                    {clearing === 'selected' ? 'Clearing…' : 'Clear selected'}
                  </Button>
                </>
              )}
              {finishedOrders.length > 0 && (
                <Button
                  variant="white"
                  size="small"
                  disabled={Boolean(clearing)}
                  onClick={handleClearFinished}
                >
                  {clearing === 'all' ? 'Clearing…' : 'Clear all finished'}
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
