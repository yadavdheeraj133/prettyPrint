import { useEffect, useState } from 'react'
import { updateMyShop } from '../../api/shops'
import Button from '../Button'
import Chip from '../Chip'
import Input from '../Input'
import { useToast } from '../Toast'

function ChecklistRow({ done, title, children }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto 1fr',
        gap: 'var(--s2)',
        alignItems: 'start',
        paddingTop: 'var(--s2)',
        borderTop: '2px solid var(--line)',
      }}
    >
      <Chip color={done ? 'm' : 'p'}>{done ? '✓' : '○'}</Chip>
      <div>
        <b>{title}</b>
        <div style={{ marginTop: 'var(--s1)' }}>{children}</div>
      </div>
    </div>
  )
}

export default function SetupChecklist({ shop, onShopChange, onGoTab }) {
  const toast = useToast()
  const [address, setAddress] = useState(shop.address || '')
  const [lat, setLat] = useState(shop.latitude ?? '')
  const [lng, setLng] = useState(shop.longitude ?? '')
  const [savingAddress, setSavingAddress] = useState(false)
  const [savingLocation, setSavingLocation] = useState(false)
  const [locating, setLocating] = useState(false)
  const [togglingOpen, setTogglingOpen] = useState(false)

  useEffect(() => {
    setAddress(shop.address || '')
    setLat(shop.latitude ?? '')
    setLng(shop.longitude ?? '')
  }, [shop.id, shop.address, shop.latitude, shop.longitude])

  const setup = shop.setup || { address: false, location: false, prices: false, payment: false, complete: false, missing: [] }

  const saveAddress = async () => {
    if (savingAddress) return
    setSavingAddress(true)
    try {
      const updated = await updateMyShop({ address: address.trim() })
      onShopChange(updated)
      toast('Address saved')
    } catch (err) {
      toast(err.message || 'Could not save address')
    } finally {
      setSavingAddress(false)
    }
  }

  const saveLocation = async (nextLat = lat, nextLng = lng) => {
    if (savingLocation) return
    if (String(nextLat).trim() === '' || String(nextLng).trim() === '') {
      toast('Enter both latitude and longitude')
      return
    }
    const latitude = Number(nextLat)
    const longitude = Number(nextLng)
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      toast('Latitude must be between -90 and 90')
      return
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      toast('Longitude must be between -180 and 180')
      return
    }
    setSavingLocation(true)
    try {
      const updated = await updateMyShop({ latitude, longitude })
      onShopChange(updated)
      toast('Location saved')
    } catch (err) {
      toast(err.message || 'Could not save location')
    } finally {
      setSavingLocation(false)
    }
  }

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by this browser')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = pos.coords.latitude
        const nextLng = pos.coords.longitude
        setLat(nextLat)
        setLng(nextLng)
        setLocating(false)
        saveLocation(nextLat, nextLng)
      },
      (err) => {
        setLocating(false)
        toast(
          err.code === 1
            ? 'Location permission denied. Enter latitude and longitude manually.'
            : 'Could not get your location. Enter it manually.'
        )
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    )
  }

  const toggleOpen = async () => {
    if (togglingOpen) return
    const next = !shop.is_open
    setTogglingOpen(true)
    try {
      const updated = await updateMyShop({ is_open: next })
      onShopChange(updated)
      toast(next ? 'Your shop is now open' : 'Your shop is now closed')
    } catch (err) {
      toast(err.message || 'Could not update shop status')
    } finally {
      setTogglingOpen(false)
    }
  }

  return (
    <div className="card" style={{ marginBottom: 'var(--s3)', boxShadow: '4px 4px 0 var(--line)' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h3>Finish shop setup</h3>
          <p className="mut" style={{ marginTop: 6 }}>
            Complete these steps to open your shop for customers.
          </p>
        </div>
        <Chip color="o">{setup.missing.length} left</Chip>
      </div>

      <div style={{ display: 'grid', gap: 0, marginTop: 'var(--s2)' }}>
        <ChecklistRow done={setup.address} title="Address">
          {setup.address ? (
            <p className="mut">{shop.address}</p>
          ) : (
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 260px' }}>
                <Input
                  id="setup-address"
                  label="Shop address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, area, city"
                />
              </div>
              <Button variant="violet" onClick={saveAddress} disabled={savingAddress || !address.trim()}>
                {savingAddress ? 'Saving…' : 'Save address'}
              </Button>
            </div>
          )}
        </ChecklistRow>

        <ChecklistRow done={setup.location} title="Location">
          {setup.location ? (
            <p className="mut">
              {Number(shop.latitude).toFixed(6)}, {Number(shop.longitude).toFixed(6)}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 'var(--s2)' }}>
              <div className="two">
                <Input
                  id="setup-lat"
                  label="Latitude"
                  type="number"
                  step="any"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  placeholder="12.9716"
                />
                <Input
                  id="setup-lng"
                  label="Longitude"
                  type="number"
                  step="any"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                  placeholder="77.5946"
                />
              </div>
              <div className="row">
                <Button variant="mint" onClick={useMyLocation} disabled={locating || savingLocation}>
                  <span aria-hidden="true">📍</span>
                  {locating ? 'Finding you…' : 'Use my current location'}
                </Button>
                <Button variant="violet" onClick={() => saveLocation()} disabled={savingLocation}>
                  {savingLocation ? 'Saving…' : 'Save location'}
                </Button>
              </div>
            </div>
          )}
        </ChecklistRow>

        <ChecklistRow done={setup.prices} title="Prices">
          {setup.prices ? (
            <p className="mut">Price list is ready. You can edit it in Shop settings.</p>
          ) : (
            <Button variant="violet" size="small" onClick={() => onGoTab('settings')}>
              Set prices
            </Button>
          )}
        </ChecklistRow>

        <ChecklistRow done={setup.payment} title="Payment setup">
          {setup.payment ? (
            <p className="mut">Shop payment details are ready.</p>
          ) : (
            <Button variant="violet" size="small" onClick={() => onGoTab('payment')}>
              Set up payment
            </Button>
          )}
        </ChecklistRow>
      </div>

      <div
        className="row"
        style={{
          justifyContent: 'space-between',
          marginTop: 'var(--s3)',
          paddingTop: 'var(--s2)',
          borderTop: '2px solid var(--line)',
        }}
      >
        <div>
          <b>Open my shop</b>
          <p className="mut" style={{ fontSize: '0.88rem' }}>
            {setup.complete
              ? shop.is_open
                ? 'Your shop is live for customers.'
                : 'All steps are done. Open your shop when you are ready.'
              : 'Finish every checklist item to open your shop.'}
          </p>
        </div>
        <Button
          variant={shop.is_open ? 'mint' : 'violet'}
          role="switch"
          aria-checked={shop.is_open}
          onClick={toggleOpen}
          disabled={togglingOpen}
        >
          {togglingOpen ? 'Updating…' : shop.is_open ? 'Shop is open · Close' : 'Open my shop'}
        </Button>
      </div>
    </div>
  )
}
