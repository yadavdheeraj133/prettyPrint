import { useCallback, useEffect, useState } from 'react'
import {
  listBlockedCustomers,
  unblockCustomer,
  updateMyShop,
} from '../../api/shops'
import { createPriceList, lockPriceList, updatePriceList } from '../../api/priceList'
import Button from '../Button'
import Chip from '../Chip'
import Input from '../Input'
import { useToast } from '../Toast'
import { rupee } from '../../lib/format'

const EMPTY_PRICE_FORM = {
  bw: '',
  color: '',
  extra: '',
  a3: '',
}

export default function ShopSettings({ shop, onShopChange, onRefresh }) {
  const toast = useToast()
  const [name, setName] = useState(shop.name || '')
  const [address, setAddress] = useState(shop.address || '')
  const [lat, setLat] = useState(shop.latitude ?? '')
  const [lng, setLng] = useState(shop.longitude ?? '')
  const [savingShop, setSavingShop] = useState(false)
  const [togglingOpen, setTogglingOpen] = useState(false)
  const [locating, setLocating] = useState(false)

  const [priceList, setPriceList] = useState(shop.price_list || null)
  const [priceForm, setPriceForm] = useState(EMPTY_PRICE_FORM)
  const [savingPrices, setSavingPrices] = useState(false)
  const [locking, setLocking] = useState(false)
  const [blockedCustomers, setBlockedCustomers] = useState([])
  const [blockedLoading, setBlockedLoading] = useState(false)
  const [unblockingId, setUnblockingId] = useState(null)

  useEffect(() => {
    setName(shop.name || '')
    setAddress(shop.address || '')
    setLat(shop.latitude ?? '')
    setLng(shop.longitude ?? '')
  }, [shop.id, shop.name, shop.address, shop.latitude, shop.longitude])

  useEffect(() => {
    setPriceList(shop.price_list || null)
  }, [shop.price_list])

  const loadBlockedCustomers = useCallback(async () => {
    setBlockedLoading(true)
    try {
      const list = await listBlockedCustomers()
      setBlockedCustomers(Array.isArray(list) ? list : [])
    } catch (err) {
      toast(err.message || 'Could not load blocked customers')
    } finally {
      setBlockedLoading(false)
    }
  }, [toast])

  useEffect(() => {
    loadBlockedCustomers()
  }, [loadBlockedCustomers, shop.id])

  const handleUnblockCustomer = async (customer) => {
    if (unblockingId) return
    setUnblockingId(customer.customer_id)
    try {
      await unblockCustomer(customer.customer_id)
      setBlockedCustomers((prev) =>
        prev.filter((item) => Number(item.customer_id) !== Number(customer.customer_id))
      )
      toast('Customer unblocked')
    } catch (err) {
      toast(err.message || 'Could not unblock customer')
    } finally {
      setUnblockingId(null)
    }
  }

  useEffect(() => {
    if (!priceList) {
      setPriceForm(EMPTY_PRICE_FORM)
      return
    }
    setPriceForm({
      bw: String(priceList.bw_per_page ?? ''),
      color: String(priceList.color_per_page ?? ''),
      extra: String(priceList.double_side_extra ?? ''),
      a3: String(priceList.a3_per_page ?? ''),
    })
  }, [priceList])

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by this browser')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude)
        setLng(pos.coords.longitude)
        setLocating(false)
        toast('Location filled. Save changes to keep it.')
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

  const handleSaveShop = async () => {
    if (savingShop) return
    const cleanName = name.trim()
    if (!cleanName) {
      toast('Shop name is required')
      return
    }
    const latText = String(lat).trim()
    const lngText = String(lng).trim()
    const latitude = latText === '' ? null : Number(latText)
    const longitude = lngText === '' ? null : Number(lngText)
    if (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) {
      toast('Latitude must be between -90 and 90')
      return
    }
    if (longitude !== null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) {
      toast('Longitude must be between -180 and 180')
      return
    }
    setSavingShop(true)
    try {
      const updated = await updateMyShop({
        name: cleanName,
        address: address.trim(),
        latitude,
        longitude,
      })
      onShopChange(updated)
      toast('Shop details saved')
    } catch (err) {
      toast(err.message || 'Could not save shop details')
    } finally {
      setSavingShop(false)
    }
  }

  const handleToggleOpen = async () => {
    if (togglingOpen) return
    const next = !shop.is_open
    setTogglingOpen(true)
    try {
      const updated = await updateMyShop({ is_open: next })
      onShopChange(updated)
      toast(next ? 'Shop opened' : 'Shop closed')
    } catch (err) {
      toast(err.message || 'Could not update shop status')
    } finally {
      setTogglingOpen(false)
    }
  }

  const handleSavePrices = async () => {
    if (savingPrices || priceList?.is_locked) return
    const payload = {
      bw_per_page: Number(priceForm.bw),
      color_per_page: Number(priceForm.color),
      double_side_extra: Number(priceForm.extra),
      a3_per_page: Number(priceForm.a3),
    }
    const filled = ['bw', 'color', 'extra', 'a3'].every(
      (key) => String(priceForm[key]).trim() !== ''
    )
    if (
      !filled ||
      !Number.isFinite(payload.bw_per_page) ||
      !Number.isFinite(payload.color_per_page) ||
      !Number.isFinite(payload.double_side_extra) ||
      !Number.isFinite(payload.a3_per_page) ||
      payload.bw_per_page <= 0 ||
      payload.color_per_page <= 0 ||
      payload.a3_per_page <= 0 ||
      payload.double_side_extra < 0
    ) {
      toast('Enter valid prices: B/W, Colour and A3 above 0, double-side 0 or more')
      return
    }
    setSavingPrices(true)
    try {
      const updated = priceList
        ? await updatePriceList(shop.id, payload)
        : await createPriceList({ shop_id: shop.id, ...payload })
      setPriceList(updated)
      onRefresh()
      toast(priceList ? 'Prices updated' : 'Price list created')
    } catch (err) {
      toast(err.message || 'Could not save prices')
    } finally {
      setSavingPrices(false)
    }
  }

  const handleLock = async () => {
    if (!priceList || priceList.is_locked || locking) return
    setLocking(true)
    try {
      const updated = await lockPriceList(shop.id)
      setPriceList(updated)
      onRefresh()
      toast('Prices locked')
    } catch (err) {
      toast(err.message || 'Could not lock prices')
    } finally {
      setLocking(false)
    }
  }

  const locked = Boolean(priceList?.is_locked)
  const setup = shop.setup || { complete: false }

  return (
    <div style={{ display: 'grid', gap: 'var(--s3)', paddingBottom: 'var(--s6)' }}>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3>Shop details</h3>
            <p className="mut" style={{ marginTop: 6 }}>
              Name, address and map location shown to customers.
            </p>
          </div>
          <Chip color={shop.is_open ? 'm' : 'p'}>{shop.is_open ? 'Open' : 'Closed'}</Chip>
        </div>

        <div style={{ display: 'grid', gap: 'var(--s2)', marginTop: 'var(--s3)' }}>
          <Input
            id="shop-name"
            label="Shop name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            id="shop-address"
            label="Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street, area, city"
          />
          <div className="two">
            <Input
              id="shop-lat"
              label="Latitude"
              type="number"
              step="any"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="12.9716"
            />
            <Input
              id="shop-lng"
              label="Longitude"
              type="number"
              step="any"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="77.5946"
            />
          </div>
          <div className="row">
            <Button variant="mint" onClick={useMyLocation} disabled={locating}>
              <span aria-hidden="true">📍</span>
              {locating ? 'Finding you…' : 'Use my current location'}
            </Button>
            <Button variant="violet" onClick={handleSaveShop} disabled={savingShop}>
              {savingShop ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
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
            <b>Shop status</b>
            <p className="mut" style={{ fontSize: '0.88rem' }}>
              {shop.is_open
                ? 'Customers can see and order from your shop.'
                : setup.complete
                ? 'Your shop is closed. Open it when you are ready.'
                : 'Complete the setup checklist before opening your shop.'}
            </p>
          </div>
          <Button
            variant={shop.is_open ? 'mint' : 'violet'}
            role="switch"
            aria-checked={shop.is_open}
            onClick={handleToggleOpen}
            disabled={togglingOpen}
          >
            {togglingOpen ? 'Updating…' : shop.is_open ? 'Open · Close shop' : 'Open shop'}
          </Button>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <b>Rates per page</b>
          {priceList && (
            <Button
              size="small"
              variant="white"
              onClick={handleLock}
              disabled={locked || locking}
            >
              {locked ? '🔒 Locked' : locking ? 'Locking…' : 'Lock prices'}
            </Button>
          )}
        </div>

        {priceList ? (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: 'var(--s2)',
                marginTop: 'var(--s2)',
              }}
            >
              <Input
                id="rate-bw"
                label="B/W per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.bw}
                disabled={locked || savingPrices}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, bw: e.target.value }))}
              />
              <Input
                id="rate-color"
                label="Colour per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.color}
                disabled={locked || savingPrices}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, color: e.target.value }))}
              />
              <Input
                id="rate-extra"
                label="Double-side extra"
                type="number"
                min="0"
                step="0.5"
                value={priceForm.extra}
                disabled={locked || savingPrices}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, extra: e.target.value }))}
              />
              <Input
                id="rate-a3"
                label="A3 per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.a3}
                disabled={locked || savingPrices}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, a3: e.target.value }))}
              />
            </div>
            <div className="row" style={{ marginTop: 'var(--s2)' }}>
              <Button
                size="small"
                variant="violet"
                onClick={handleSavePrices}
                disabled={locked || savingPrices}
              >
                {savingPrices ? 'Saving…' : 'Save prices'}
              </Button>
              <span className="mut" style={{ fontSize: '0.85rem' }}>
                {locked
                  ? 'Prices are locked and cannot be edited.'
                  : `Current: B/W ${rupee(priceList.bw_per_page)} · Colour ${rupee(
                      priceList.color_per_page
                    )} · Double +${rupee(priceList.double_side_extra)} · A3 ${rupee(
                      priceList.a3_per_page
                    )}`}
              </span>
            </div>
          </>
        ) : (
          <>
            <p className="mut" style={{ marginTop: 'var(--s2)' }}>
              No price list set for this shop yet. Enter your rates to create one.
            </p>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
                gap: 'var(--s2)',
                marginTop: 'var(--s2)',
              }}
            >
              <Input
                id="rate-bw"
                label="B/W per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.bw}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, bw: e.target.value }))}
              />
              <Input
                id="rate-color"
                label="Colour per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.color}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, color: e.target.value }))}
              />
              <Input
                id="rate-extra"
                label="Double-side extra"
                type="number"
                min="0"
                step="0.5"
                value={priceForm.extra}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, extra: e.target.value }))}
              />
              <Input
                id="rate-a3"
                label="A3 per page"
                type="number"
                min="0.01"
                step="0.5"
                value={priceForm.a3}
                onChange={(e) => setPriceForm((prev) => ({ ...prev, a3: e.target.value }))}
              />
            </div>
            <div className="row" style={{ marginTop: 'var(--s2)' }}>
              <Button
                size="small"
                variant="violet"
                onClick={handleSavePrices}
                disabled={savingPrices}
              >
                {savingPrices ? 'Creating…' : 'Create price list'}
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <b>Blocked customers</b>
        {blockedLoading ? (
          <p className="mut" style={{ marginTop: 'var(--s2)' }}>
            Loading blocked customers…
          </p>
        ) : blockedCustomers.length === 0 ? (
          <p className="mut" style={{ marginTop: 'var(--s2)' }}>
            No blocked customers.
          </p>
        ) : (
          <div
            style={{
              display: 'grid',
              gap: 'var(--s2)',
              marginTop: 'var(--s2)',
            }}
          >
            {blockedCustomers.map((customer) => (
              <div
                key={customer.customer_id}
                className="row"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>{customer.name || `Customer #${customer.customer_id}`}</span>
                <Button
                  size="small"
                  variant="violet"
                  disabled={unblockingId === customer.customer_id}
                  onClick={() => handleUnblockCustomer(customer)}
                >
                  {unblockingId === customer.customer_id
                    ? 'Unblocking…'
                    : 'Unblock'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
