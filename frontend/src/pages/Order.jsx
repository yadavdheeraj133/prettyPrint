import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { createOrder } from '../api/orders'
import QRCode from 'qrcode'
import { createPayment, fetchPaymentQr, getPaymentInfo } from '../api/payments'
import { getPriceList } from '../api/priceList'
import { listShops } from '../api/shops'
import Button from '../components/Button'
import Chip from '../components/Chip'
import EmptyState from '../components/EmptyState'
import Input from '../components/Input'
import PaymentMethods from '../components/PaymentMethods'
import Seg from '../components/Seg'
import { ShopCardSkeleton } from '../components/Skeleton'
import Ticket from '../components/Ticket'
import { useToast } from '../components/Toast'
import { useOrderDraft } from '../context/OrderDraftContext'
import { useAuth } from '../context/AuthContext'
import { fireConfetti } from '../components/Confetti'
import { useCountUp } from '../hooks/useCountUp'
import { useSocket } from '../hooks/useSocket'
import { countFilePages, validateFile } from '../lib/files'
import {
  formatDistance,
  rateFor,
  rupee,
  totalFor,
} from '../lib/format'
import { scrollToTop } from '../lib/scroll'

const STEP_LABELS = ['Your file', 'Choose shop', 'Pay']

async function loadRates(shops) {
  const entries = await Promise.all(
    shops.map(async (shop) => {
      try {
        return [shop.id, await getPriceList(shop.id)]
      } catch {
        return [shop.id, null]
      }
    })
  )
  return Object.fromEntries(entries)
}

export default function Order() {
  const navigate = useNavigate()
  const location = useLocation()
  const knownCoords = location.state?.coords
  const toast = useToast()
  const { user } = useAuth()
  const { socket } = useSocket(Boolean(user))
  const { draft, patch, setFile, setStep, reset } = useOrderDraft()
  const [searchParams] = useSearchParams()
  const shopParam = searchParams.get('shop')
  const payParam = searchParams.get('pay')
  const payOrderId = useMemo(() => {
    const id = Number(payParam)
    return payParam && Number.isInteger(id) && id > 0 ? id : null
  }, [payParam])

  const [shops, setShops] = useState([])
  const [rates, setRates] = useState({})
  const [shopsLoading, setShopsLoading] = useState(true)
  const [shopsError, setShopsError] = useState('')

  const [fileError, setFileError] = useState('')
  const [counting, setCounting] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [method, setMethod] = useState('qr')
  const [txnId, setTxnId] = useState('')
  const [txnError, setTxnError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [creatingOrder, setCreatingOrder] = useState(false)
  const [paymentInfo, setPaymentInfo] = useState(null)
  const [paymentLoading, setPaymentLoading] = useState(false)
  const [paymentError, setPaymentError] = useState('')
  const [paymentReloadKey, setPaymentReloadKey] = useState(0)
  const [qrImageUrl, setQrImageUrl] = useState(null)
  const [qrLoading, setQrLoading] = useState(false)
  const [qrError, setQrError] = useState('')
  const [qrReloadKey, setQrReloadKey] = useState(0)
  const [liveOrder, setLiveOrder] = useState({
    id: null,
    token_number: null,
    status: null,
  })

  const fileInputRef = useRef(null)
  const txnRef = useRef(null)
  const createdOrderRef = useRef(draft.createdOrder)
  const mountedRef = useRef(false)

  useEffect(() => {
    createdOrderRef.current = draft.createdOrder
  }, [draft.createdOrder])

  useEffect(() => {
    if (draft.step === 4) reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!payOrderId) return
    createdOrderRef.current = null
    setStep(3)
    setTxnId('')
    setTxnError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payOrderId])

  useEffect(() => {
    if (shopParam) patch({ shopId: Number(shopParam) })
  }, [shopParam, patch])

  useEffect(() => {
    scrollToTop(true)
  }, [draft.step])

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      return
    }
    createdOrderRef.current = null
    if (draft.createdOrder) patch({ createdOrder: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.file, draft.color, draft.size, draft.dbl, draft.copies, draft.shopId])

  const fetchShops = useCallback(async () => {
    setShopsLoading(true)
    setShopsError('')
    try {
      const list = await listShops(knownCoords?.lat, knownCoords?.lng)
      const safeList = Array.isArray(list) ? list : []
      setShops(safeList)
      setRates(await loadRates(safeList))
    } catch (err) {
      setShopsError(err.message || 'Could not load shops')
    } finally {
      setShopsLoading(false)
    }
  }, [knownCoords?.lat, knownCoords?.lng])

  useEffect(() => {
    fetchShops()
  }, [fetchShops])

  const selectedShop = useMemo(
    () => shops.find((s) => Number(s.id) === Number(draft.shopId)) || null,
    [shops, draft.shopId]
  )
  const selectedPriceList = selectedShop ? rates[selectedShop.id] : null
  const rate = selectedPriceList ? rateFor(selectedPriceList, draft) : null
  const total = selectedPriceList ? totalFor(selectedPriceList, draft) : null
  const orderIdForPayment = payOrderId || draft.createdOrder?.id || null

  useEffect(() => {
    if (!orderIdForPayment) {
      setLiveOrder({ id: null, token_number: null, status: null })
      return
    }
    setLiveOrder({
      id: orderIdForPayment,
      token_number: draft.createdOrder?.token_number ?? draft.lastOrder?.token_number ?? null,
      status: draft.createdOrder?.status ?? draft.lastOrder?.status ?? 'received',
    })
  }, [orderIdForPayment, draft.createdOrder?.token_number, draft.createdOrder?.status, draft.lastOrder?.token_number, draft.lastOrder?.status])

  useEffect(() => {
    if (!socket || !user) return undefined

    const join = () => socket.emit('joinCustomer', user.id)
    join()
    socket.on('connect', join)

    const onStatus = (payload) => {
      if (!payload?.order_id) return
      if (!orderIdForPayment || Number(payload.order_id) !== Number(orderIdForPayment)) return
      setLiveOrder((prev) => {
        const sameOrder = Number(prev.id) === Number(payload.order_id)
        const nextToken =
          Object.prototype.hasOwnProperty.call(payload, 'token_number')
            ? payload.token_number
            : sameOrder
            ? prev.token_number
            : null
        return {
          id: Number(payload.order_id),
          token_number: nextToken,
          status: payload.status ?? (sameOrder ? prev.status : 'received'),
        }
      })
      if (payload.payment_status === 'paid' && payload.token_number != null) {
        toast(`Payment confirmed. Your token is #${payload.token_number}`)
      } else if (payload.status === 'cancelled' && payload.payment_status !== 'paid') {
        toast('Order cancelled: payment was not confirmed')
      }
    }

    const onJoinError = (payload) => {
      if (payload?.message) toast(payload.message)
    }

    socket.on('orderStatusUpdated', onStatus)
    socket.on('roomJoinError', onJoinError)

    return () => {
      socket.off('connect', join)
      socket.off('orderStatusUpdated', onStatus)
      socket.off('roomJoinError', onJoinError)
    }
  }, [socket, user, orderIdForPayment, toast])

  useEffect(() => {
    const orderId = draft.step === 3 ? orderIdForPayment : null
    if (!orderId) {
      setPaymentInfo(null)
      setPaymentError('')
      setPaymentLoading(false)
      return undefined
    }

    let alive = true
    setPaymentInfo(null)
    setPaymentLoading(true)
    setPaymentError('')
    getPaymentInfo(orderId)
      .then((info) => {
        if (alive) setPaymentInfo(info)
      })
      .catch((err) => {
        if (alive) {
          setPaymentInfo(null)
          setPaymentError(err.message || 'Could not load payment details')
        }
      })
      .finally(() => {
        if (alive) setPaymentLoading(false)
      })

    return () => {
      alive = false
    }
  }, [draft.step, orderIdForPayment, paymentReloadKey])

  useEffect(() => {
    const upiLink = paymentInfo?.upi_link
    const qrUrl = paymentInfo?.qr_url
    if (draft.step !== 3 || !orderIdForPayment || (!upiLink && !qrUrl)) {
      setQrImageUrl(null)
      setQrError('')
      setQrLoading(false)
      return undefined
    }

    let alive = true
    let objectUrl = null
    setQrImageUrl(null)
    setQrLoading(true)
    setQrError('')

    const loadQr = async () => {
      if (upiLink) {
        const dataUrl = await QRCode.toDataURL(upiLink, {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 420,
        })
        if (alive) setQrImageUrl(dataUrl)
        return
      }

      const blob = await fetchPaymentQr(orderIdForPayment)
      if (!alive) return
      objectUrl = URL.createObjectURL(blob)
      setQrImageUrl(objectUrl)
    }

    loadQr()
      .catch((err) => {
        if (alive) {
          setQrImageUrl(null)
          setQrError(
            err.message ||
              (upiLink
                ? 'Could not generate the payment QR code.'
                : 'Could not load the shop QR code.')
          )
        }
      })
      .finally(() => {
        if (alive) setQrLoading(false)
      })

    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [draft.step, orderIdForPayment, paymentInfo?.upi_link, paymentInfo?.qr_url, qrReloadKey])

  const displayShopName =
    paymentInfo?.shop_name || selectedShop?.name || 'the shop'
  const displayTotal =
    paymentInfo?.amount !== undefined && paymentInfo?.amount !== null
      ? Number(paymentInfo.amount)
      : total
  const rolledTotal = useCountUp(displayTotal ?? 0)

  const handleFile = async (file) => {
    const problem = validateFile(file)
    if (problem) {
      setFileError(problem)
      toast(problem)
      return
    }
    setFileError('')
    setCounting(true)
    const pages = await countFilePages(file)
    setCounting(false)
    setFile(file, pages)
    if (pages === null) {
      toast('Could not read the page count here. The shop will count it on upload.')
    }
  }

  const onFileChange = (e) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
    e.target.value = ''
  }

  const onDrop = (e) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  const goNext = async () => {
    if (draft.step === 1) {
      if (!draft.file) {
        toast('Add a file first')
        return
      }
      setStep(2)
      return
    }

    if (draft.step === 2) {
      if (!draft.shopId) {
        toast('Choose a shop first')
        return
      }
      if (selectedShop?.payment_ready === false) {
        toast('This shop is not ready for payments yet')
        return
      }
      if (!draft.file) {
        toast('Your file is missing. Go back and choose it.')
        return
      }
      if (creatingOrder) return

      setCreatingOrder(true)
      try {
        let order = createdOrderRef.current
        if (!order) {
          const form = new FormData()
          form.append('file', draft.file)
          form.append('shop_id', String(draft.shopId))
          form.append('paper_size', draft.size)
          form.append('is_color', String(draft.color))
          form.append('is_double_sided', String(draft.dbl))
          form.append('copies', String(draft.copies))

          order = await createOrder(form)
          createdOrderRef.current = order
          patch({ createdOrder: order, pages: order.pages ?? draft.pages })
        }
        setStep(3)
      } catch (err) {
        if (err.status === 401) {
          navigate('/login', { state: { from: '/order' } })
        } else {
          toast(err.message || 'Could not start payment')
        }
      } finally {
        setCreatingOrder(false)
      }
    }
  }

  const handlePaid = async () => {
    if (submitting) return
    if (!txnId.trim()) {
      setTxnError('Enter the UPI transaction ID from your payment app.')
      txnRef.current?.focus()
      return
    }
    const orderId = orderIdForPayment
    if (!orderId) {
      toast('Create the order before paying.')
      return
    }
    setTxnError('')
    setSubmitting(true)

    try {
      let payment = null
      try {
        payment = await createPayment({
          order_id: orderId,
          payment_method: method,
          transaction_id: txnId.trim(),
        })
      } catch (err) {
        if (
          err.status !== 409 ||
          !/already exists/i.test(err.message || '')
        ) {
          throw err
        }
      }

      const order = createdOrderRef.current || {
        id: orderId,
        shop_id: paymentInfo?.shop_id,
        shop_name: paymentInfo?.shop_name,
        total_price: paymentInfo?.amount,
      }
      order.token_number = payment?.token_number ?? order.token_number ?? null
      patch({ lastOrder: order, createdOrder: order })
      setLiveOrder({
        id: orderId,
        token_number: payment?.token_number ?? order.token_number ?? null,
        status: order.status || 'received',
      })
      setStep(4)
      fireConfetti()
      toast('Order placed')
    } catch (err) {
      if (err.status === 401) {
        navigate('/login', { state: { from: '/order' } })
      } else if (err.status === 400 || err.status === 409) {
        setTxnError(err.message || 'Could not place the order')
        txnRef.current?.focus()
      } else {
        toast(err.message || 'Could not place the order')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const startAnother = () => {
    if (payOrderId) navigate('/order', { replace: true })
    reset()
    setTxnId('')
    setTxnError('')
    setMethod('qr')
    setPaymentInfo(null)
    setPaymentError('')
    setLiveOrder({ id: null, token_number: null, status: null })
    createdOrderRef.current = null
    window.scrollTo(0, 0)
  }

  const step = draft.step
  const direction = draft.direction
  const successOrder = draft.lastOrder || createdOrderRef.current
  const successShop =
    shops.find((s) => Number(s.id) === Number(successOrder?.shop_id)) ||
    selectedShop
  const liveMatches =
    liveOrder.id != null && Number(liveOrder.id) === Number(successOrder?.id)
  const successToken = liveMatches
    ? liveOrder.token_number
    : successOrder?.token_number ?? null
  const successStatus = liveMatches && liveOrder.status
    ? liveOrder.status
    : successOrder?.status || 'received'

  const pickupName =
    paymentInfo?.shop_name || selectedShop?.name || successShop?.name
  const pickupAddress =
    paymentInfo?.shop_address || selectedShop?.address || successShop?.address
  const pickupDirectionsUrl =
    paymentInfo?.directions_url ||
    selectedShop?.directions_url ||
    successShop?.directions_url
  const pickupLine = pickupName ? (
    <div
      className="row"
      style={{ alignItems: 'center', marginTop: 8 }}
    >
      <p className="mut" style={{ fontSize: '0.85rem' }}>
        Pick up from <b style={{ color: 'var(--ink)' }}>{pickupName}</b>
        {pickupAddress ? ` · ${pickupAddress}` : ''}
      </p>
      {pickupDirectionsUrl && (
        <Button
          variant="white"
          size="small"
          href={pickupDirectionsUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Get directions
        </Button>
      )}
    </div>
  ) : null

  let body = null

  if (step === 1) {
    body = (
      <div className="card f">
        <label
          className={`drop ${draft.file ? 'has' : ''} ${dragOver ? 'drag' : ''}`.trim()}
          htmlFor="file"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false)
          }}
          onDrop={onDrop}
        >
          <div style={{ fontSize: '2.2rem', lineHeight: 1 }} aria-hidden="true">
            {draft.file ? '✅' : '📄'}
          </div>
          <b style={{ display: 'block', marginTop: 'var(--s1)' }}>
            {draft.file
              ? draft.fileName
              : 'Drop your file here or tap to choose'}
          </b>
          <p className="mut">
            {counting
              ? 'Counting pages…'
              : draft.file
              ? draft.pages
                ? `${draft.pages} ${draft.pages === 1 ? 'page' : 'pages'} found`
                : 'Page count will be confirmed when you send it'
              : 'PDF, JPG or PNG · up to 10 MB'}
          </p>
          {draft.file && (
            <p className="mut" style={{ fontSize: '0.85rem' }}>
              Tap to choose a different file
            </p>
          )}
        </label>
        <input
          ref={fileInputRef}
          id="file"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          hidden
          onChange={onFileChange}
        />
        {fileError && (
          <p className="err" role="alert">
            {fileError}
          </p>
        )}

        <div className="two">
          <div>
            <label id="colour-label">Colour</label>
            <Seg
              label="Colour"
              value={draft.color}
              onChange={(value) => patch({ color: Boolean(value) })}
              options={[
                { value: false, label: 'B/W' },
                { value: true, label: 'Colour' },
              ]}
            />
          </div>
          <div>
            <label id="paper-label">Paper</label>
            <Seg
              label="Paper size"
              value={draft.size}
              onChange={(value) => patch({ size: value })}
              options={[
                { value: 'A4', label: 'A4' },
                { value: 'A3', label: 'A3' },
              ]}
            />
          </div>
        </div>

        <div className="two">
          <Input
            id="cp"
            label="Copies"
            type="number"
            min="1"
            max="99"
            inputMode="numeric"
            value={draft.copies}
            onChange={(e) => {
              const next = Math.max(1, Math.min(99, Number(e.target.value) || 1))
              patch({ copies: next })
            }}
          />
          <div>
            <label>Sides</label>
            <Seg
              label="Sides"
              value={draft.dbl}
              onChange={(value) => patch({ dbl: Boolean(value) })}
              options={[
                { value: false, label: 'Single' },
                { value: true, label: 'Double' },
              ]}
            />
          </div>
        </div>

        <div>
          <Button
            variant="violet"
            onClick={goNext}
            disabled={!draft.file || counting}
          >
            Choose a shop
          </Button>
        </div>
      </div>
    )
  }

  if (step === 2) {
    body = (
      <>
        {shopsLoading && (
          <div style={{ display: 'grid', gap: 'var(--s3)' }} aria-busy="true">
            <ShopCardSkeleton />
            <ShopCardSkeleton />
            <ShopCardSkeleton />
          </div>
        )}

        {!shopsLoading && shopsError && (
          <EmptyState
            icon="📡"
            title="Could not load shops"
            text={shopsError}
            action={
              <Button variant="violet" onClick={fetchShops}>
                Try again
              </Button>
            }
          />
        )}

        {!shopsLoading && !shopsError && shops.length === 0 && (
          <EmptyState
            icon="🏪"
            title="No shops available"
            text="No print shops are open right now. Try again in a little while."
            action={
              <Button variant="white" onClick={fetchShops}>
                Refresh
              </Button>
            }
          />
        )}

        {!shopsLoading &&
          !shopsError &&
          shops.map((shop, i) => {
            const priceList = rates[shop.id]
            const price = totalFor(priceList, draft)
            const open = shop.is_open !== false
            const paymentReady = shop.payment_ready !== false
            const selectable = open && paymentReady
            const selected = Number(draft.shopId) === Number(shop.id)
            const distance = formatDistance(shop.distance_km)

            return (
              <div
                key={shop.id}
                className={`card shop stg ${selected ? 'sel' : ''}`.trim()}
                style={{ '--d': `${i * 80}ms`, opacity: selectable ? 1 : 0.55 }}
                role="button"
                tabIndex={selectable ? 0 : -1}
                aria-pressed={selected}
                aria-disabled={!selectable}
                onClick={() => selectable && patch({ shopId: shop.id })}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && selectable) {
                    e.preventDefault()
                    patch({ shopId: shop.id })
                  }
                }}
              >
                <div>
                  <h3>{shop.name}</h3>
                  <p className="mut">
                    {shop.address}
                    {distance ? ` · ${distance} away` : ''}
                  </p>
                  {!open ? (
                    <p className="mut" style={{ fontSize: '0.88rem' }}>
                      This shop is currently closed.
                    </p>
                  ) : !paymentReady ? (
                    <p className="mut" style={{ fontSize: '0.88rem' }}>
                      This shop is not ready for payments yet
                    </p>
                  ) : null}
                </div>
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    gap: 8,
                  }}
                >
                  <b>{price !== null ? rupee(price) : '—'}</b>
                  {shop.directions_url && (
                    <Button
                      variant="white"
                      size="small"
                      href={shop.directions_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      Get directions
                    </Button>
                  )}
                </div>
              </div>
            )
          })}

        <div className="row" style={{ marginTop: 'var(--s3)' }}>
          <Button variant="white" onClick={() => setStep(1)}>
            Back
          </Button>
          <Button
            variant="violet"
            onClick={goNext}
            disabled={
              !draft.shopId ||
              shopsLoading ||
              creatingOrder ||
              selectedShop?.payment_ready === false
            }
          >
            {creatingOrder ? 'Starting payment…' : 'Continue to payment'}
          </Button>
        </div>
      </>
    )
  }

  if (step === 3) {
    body = (
      <div className="card">
        <h3 style={{ marginBottom: 'var(--s2)' }}>
          Pay {displayTotal !== null ? rupee(displayTotal) : 'the shop'}
        </h3>

        {paymentLoading ? (
          <p className="mut">Loading the shop&apos;s payment details…</p>
        ) : paymentError ? (
          <div>
            <p className="err" role="alert">
              {paymentError}
            </p>
            <div className="row">
              <Button
                variant="white"
                onClick={() => (payOrderId ? navigate('/orders') : setStep(2))}
              >
                Back
              </Button>
              <Button
                variant="violet"
                onClick={() => setPaymentReloadKey((k) => k + 1)}
              >
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="mut" style={{ marginBottom: 'var(--s2)' }}>
              Pay {displayShopName} exactly{' '}
              {displayTotal !== null ? rupee(displayTotal) : 'the shown amount'}.
            </p>
            {pickupLine}

            {paymentInfo && !paymentInfo.payment_ready && (
              <p className="err" role="alert">
                This shop has not added payment details yet. Go back and choose
                another shop.
              </p>
            )}

            <PaymentMethods
              selected={method}
              onSelect={setMethod}
              total={displayTotal}
              upiId={paymentInfo?.upi_id}
              upiLink={paymentInfo?.upi_link}
              shopName={paymentInfo?.shop_name || selectedShop?.name}
              qrImageUrl={qrImageUrl}
              qrLoading={qrLoading}
              qrError={qrError}
              onRetryQr={() => setQrReloadKey((k) => k + 1)}
            />

            <div style={{ marginBottom: 'var(--s3)' }}>
              <Input
                ref={txnRef}
                id="txn"
                label="UPI transaction ID"
                placeholder="e.g. 4281 7391 0042"
                autoComplete="off"
                value={txnId}
                error={txnError}
                onChange={(e) => {
                  setTxnId(e.target.value)
                  if (txnError) setTxnError('')
                }}
              />
            </div>

            <div className="row">
              <Button
                variant="white"
                onClick={() => (payOrderId ? navigate('/orders') : setStep(2))}
                disabled={submitting}
              >
                Back
              </Button>
              <Button
                variant="mint"
                onClick={handlePaid}
                disabled={
                  submitting ||
                  paymentLoading ||
                  !paymentInfo?.payment_ready
                }
              >
                {submitting ? 'Confirming…' : 'I have paid · Get my token'}
              </Button>
            </div>

            <p
              className="mut"
              style={{ marginTop: 'var(--s2)', fontSize: '0.9rem' }}
            >
              The shop confirms your payment, usually within a minute.
            </p>
          </>
        )}
      </div>
    )
  }

  if (step === 4) {
    if (successStatus === 'cancelled') {
      body = (
        <div
          className="card"
          style={{ maxWidth: 520, margin: '20px auto', textAlign: 'center' }}
        >
          <Chip color="p">Cancelled</Chip>
          <p style={{ marginTop: 'var(--s2)', fontWeight: 700 }}>
            {successToken == null
              ? 'Cancelled: payment was not confirmed'
              : 'This order was cancelled.'}
          </p>
          <div
            className="row"
            style={{ justifyContent: 'center', marginTop: 'var(--s3)' }}
          >
            <Button variant="violet" to="/orders">
              Track my order
            </Button>
            <Button variant="white" onClick={startAnother}>
              Start another
            </Button>
          </div>
        </div>
      )
    } else if (successToken == null) {
      body = (
        <div
          className="card"
          style={{ maxWidth: 520, margin: '20px auto', textAlign: 'center' }}
        >
          <Chip color="o">Payment pending</Chip>
          <p
            style={{
              marginTop: 'var(--s2)',
              fontSize: '1.05rem',
              fontWeight: 700,
            }}
          >
            Waiting for the shop to confirm your payment. Your token will appear
            after that.
          </p>
          <p
            className="mut"
            style={{ marginTop: 'var(--s2)', fontSize: '0.9rem' }}
          >
            You can close this page. We will update it live when the shop
            confirms.
          </p>
          {pickupLine}
          <div
            className="row"
            style={{ justifyContent: 'center', marginTop: 'var(--s3)' }}
          >
            <Button variant="violet" to="/orders">
              Track my order
            </Button>
            <Button variant="white" onClick={startAnother}>
              Start another
            </Button>
          </div>
        </div>
      )
    } else {
      body = (
        <div style={{ paddingBottom: 'var(--s4)' }}>
          <Ticket
            shopName={successOrder?.shop_name || successShop?.name || 'Your print shop'}
            pickup={successStatus === 'picked_up' ? null : pickupLine}
            token={successToken}
            style={{ margin: '20px auto', transform: 'rotate(-1.5deg)' }}
            chips={
              <>
                <Chip color="m">Paid</Chip>
                <Chip color="m">Confirmed</Chip>
              </>
            }
            note="Show this number at the counter. We will notify you when it is ready."
            action={
              <div className="row">
                <Button variant="violet" to="/orders">
                  Track my order
                </Button>
                <Button variant="white" onClick={startAnother}>
                  Start another
                </Button>
              </div>
            }
          />
        </div>
      )
    }
  }

  return (
    <div className="wrap">
      <div className="head">
        <h1 className="head-title">
          {step === 4 ? 'You are in the queue' : payOrderId ? 'Complete payment' : 'Send a file'}
        </h1>
        {step < 4 && (
          <div className="steps" aria-label="Progress">
            {STEP_LABELS.map((label, i) => {
              const state =
                step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''
              return (
                <span key={label} className={state} aria-current={state === 'on' ? 'step' : undefined}>
                  {step > i + 1 ? '✓ ' : ''}
                  {label}
                </span>
              )
            })}
          </div>
        )}
      </div>

      <div className="layout">
        <div>
          <div
            key={step}
            className={`step-panel ${direction === 'prev' ? 'prev' : 'next'}`}
          >
            {body}
          </div>
        </div>

        {step < 4 && (
          <aside
            className="card sum"
            style={{ position: 'sticky', top: 84 }}
            aria-label="Order summary"
          >
            <h3>Order summary</h3>
            <dl>
              <dt>Shop</dt>
              <dd>{paymentInfo?.shop_name || selectedShop?.name || 'Not chosen'}</dd>
              {payOrderId ? (
                <>
                  <dt>Order</dt>
                  <dd>
                    {paymentInfo?.token_number
                      ? `#${paymentInfo.token_number}`
                      : 'Payment pending'}
                  </dd>
                </>
              ) : (
                <>
                  <dt>File</dt>
                  <dd>{draft.fileName || 'Not added'}</dd>
                  <dt>Pages × copies</dt>
                  <dd>
                    {draft.pages
                      ? `${draft.pages} × ${draft.copies}`
                      : draft.file
                      ? 'Counted at upload'
                      : '—'}
                  </dd>
                  <dt>Rate per page</dt>
                  <dd>{rate !== null ? rupee(rate) : '—'}</dd>
                </>
              )}
            </dl>
            <div className="tot">
              <span>Total</span>
              <span>{displayTotal !== null ? rupee(rolledTotal) : '—'}</span>
            </div>
            {draft.file && draft.pages === null && (
              <p
                className="mut"
                style={{ marginTop: 'var(--s2)', fontSize: '0.85rem' }}
              >
                The shop counts pages when the file arrives. The server price is
                final.
              </p>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
