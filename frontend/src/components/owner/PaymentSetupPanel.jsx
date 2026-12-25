import { useEffect, useRef, useState } from 'react'
import { fetchMyShopQr, updatePaymentSetup } from '../../api/payments'
import Button from '../Button'
import Chip from '../Chip'
import Input from '../Input'
import { useToast } from '../Toast'

const UPI_PATTERN = /^[a-z0-9._-]{2,256}@[a-z]{2,64}$/
const UPI_ERROR = 'UPI ID must look like name@bank (2-256 characters before @, 2-64 letters after @, no spaces)'

const validateUpiId = (value) => {
  const clean = String(value || '').trim().toLowerCase()
  if (!clean) return ''
  return UPI_PATTERN.test(clean) ? '' : UPI_ERROR
}
const MAX_QR_SIZE = 2 * 1024 * 1024
const QR_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export default function PaymentSetupPanel({ shop, onShopChange }) {
  const toast = useToast()
  const [upiId, setUpiId] = useState(shop?.upi_id || '')
  const [upiError, setUpiError] = useState('')
  const [qrFile, setQrFile] = useState(null)
  const [saving, setSaving] = useState(false)
  const [serverQrUrl, setServerQrUrl] = useState(null)
  const [qrLoading, setQrLoading] = useState(false)
  const [qrError, setQrError] = useState('')
  const [localPreviewUrl, setLocalPreviewUrl] = useState(null)
  const fileInputRef = useRef(null)

  const ready = Boolean(shop?.setup?.payment || shop?.payment_ready)

  useEffect(() => {
    setUpiId(shop?.upi_id || '')
    setUpiError('')
  }, [shop?.id, shop?.upi_id])

  useEffect(() => {
    if (!shop?.qr_url) {
      setServerQrUrl(null)
      setQrError('')
      setQrLoading(false)
      return undefined
    }

    let alive = true
    let objectUrl = null
    setServerQrUrl(null)
    setQrError('')
    setQrLoading(true)

    fetchMyShopQr()
      .then((blob) => {
        if (!alive) return
        objectUrl = URL.createObjectURL(blob)
        setServerQrUrl(objectUrl)
      })
      .catch((err) => {
        if (alive) setQrError(err.message || 'Could not load your QR code.')
      })
      .finally(() => {
        if (alive) setQrLoading(false)
      })

    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [shop?.qr_url, shop?.qr_image])

  useEffect(() => {
    if (!qrFile) {
      setLocalPreviewUrl(null)
      return undefined
    }
    const url = URL.createObjectURL(qrFile)
    setLocalPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [qrFile])

  const handleFile = (e) => {
    const file = e.target.files?.[0] || null
    if (!file) {
      setQrFile(null)
      return
    }
    if (!QR_TYPES.includes(file.type)) {
      toast('Upload a JPG, PNG or WEBP QR image')
      setQrFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    if (file.size > MAX_QR_SIZE) {
      toast('QR image must be under 2 MB')
      setQrFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }
    setQrFile(file)
  }

  const handleSave = async () => {
    if (saving) return
    const cleanUpi = upiId.trim().toLowerCase()
    if (cleanUpi && !UPI_PATTERN.test(cleanUpi)) {
      setUpiError(UPI_ERROR)
      toast(UPI_ERROR)
      return
    }
    if (!cleanUpi && !qrFile && !shop?.qr_image) {
      toast('Add a UPI ID or upload a QR code')
      return
    }

    setSaving(true)
    try {
      const form = new FormData()
      form.append('upi_id', cleanUpi)
      if (qrFile) form.append('qr', qrFile)

      const updated = await updatePaymentSetup(form)
      onShopChange?.(updated)
      setUpiError('')
      setQrFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      toast('Payment setup saved')
    } catch (err) {
      const message = err.message || 'Could not save payment setup'
      if (message.toLowerCase().includes('upi')) setUpiError(message)
      toast(message)
    } finally {
      setSaving(false)
    }
  }

  const previewUrl = localPreviewUrl || serverQrUrl

  return (
    <div className="card" style={{ marginBottom: 'var(--s6)' }}>
      <div
        className="row"
        style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}
      >
        <div>
          <h3>Payment setup</h3>
          <p className="mut" style={{ marginTop: 6 }}>
            Add your UPI ID and QR code so customers can pay your shop directly.
          </p>
        </div>
        <Chip color={ready ? 'm' : 'p'}>{ready ? 'Ready' : 'Not set up'}</Chip>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: 'var(--s3)',
          marginTop: 'var(--s3)',
          alignItems: 'start',
        }}
      >
        <div style={{ display: 'grid', gap: 'var(--s2)' }}>
          <Input
            id="payment-upi"
            label="UPI ID"
            placeholder="yourname@bank"
            value={upiId}
            error={upiError}
            onChange={(e) => {
              const value = e.target.value
              setUpiId(value)
              setUpiError(validateUpiId(value))
            }}
            onBlur={() => setUpiError(validateUpiId(upiId))}
            hint="Customers see this only after they place an order."
          />

          <div>
            <label htmlFor="payment-qr">QR code image</label>
            <input
              ref={fileInputRef}
              id="payment-qr"
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              onChange={handleFile}
              style={{ marginTop: 8 }}
            />
            <p className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
              JPG, PNG or WEBP, up to 2 MB. Uploading a new QR replaces the old
              one.
            </p>
            {qrFile && (
              <p className="mut" style={{ fontSize: '0.85rem', marginTop: 4 }}>
                Selected: <b>{qrFile.name}</b>
              </p>
            )}
          </div>

          <div className="row">
            <Button variant="violet" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving…' : 'Save payment details'}
            </Button>
          </div>
        </div>

        <div>
          <b>Current QR code</b>
          <div style={{ marginTop: 'var(--s1)' }}>
            {qrLoading && !previewUrl ? (
              <div
                className="qr"
                style={{ display: 'grid', placeItems: 'center', fontSize: '0.8rem' }}
              >
                Loading QR…
              </div>
            ) : previewUrl ? (
              <img
                className="qr"
                src={previewUrl}
                alt="Shop payment QR code"
              />
            ) : (
              <div
                className="qr"
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  textAlign: 'center',
                  fontSize: '0.8rem',
                  padding: 12,
                }}
              >
                No QR uploaded yet
              </div>
            )}
          </div>
          {qrFile && (
            <p className="mut" style={{ fontSize: '0.85rem', marginTop: 6 }}>
              Preview of the new QR. Save to replace the current one.
            </p>
          )}
          {qrError && !qrFile && (
            <p className="err" style={{ fontSize: '0.85rem', marginTop: 6 }}>
              {qrError}
            </p>
          )}
        </div>
      </div>

      <p className="mut" style={{ marginTop: 'var(--s3)', fontSize: '0.9rem' }}>
        Customers see your UPI ID and QR only after they place an order. Your QR
        image is stored separately from order files and is never removed by
        order cleanup.
      </p>
    </div>
  )
}
