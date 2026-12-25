import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { getPriceList } from '../api/priceList'
import { listShops, nearbyShops } from '../api/shops'
import Button from '../components/Button'
import Chip from '../components/Chip'
import EmptyState from '../components/EmptyState'
import Select from '../components/Select'
import { ShopCardSkeleton } from '../components/Skeleton'
import { useToast } from '../components/Toast'
import { formatDistance, rupee } from '../lib/format'

async function loadRates(shops) {
  const entries = await Promise.all(
    shops.map(async (shop) => {
      try {
        const priceList = await getPriceList(shop.id)
        return [shop.id, priceList]
      } catch {
        return [shop.id, null]
      }
    })
  )
  return Object.fromEntries(entries)
}

export default function Shops() {
  const navigate = useNavigate()
  const toast = useToast()
  const [shops, setShops] = useState([])
  const [rates, setRates] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [coords, setCoords] = useState(null)
  const [radius, setRadius] = useState(5)
  const [locating, setLocating] = useState(false)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const list = await listShops()
      const safeList = Array.isArray(list) ? list : []
      setShops(safeList)
      setRates(await loadRates(safeList))
    } catch (err) {
      setError(err.message || 'Could not load shops')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadNearby = useCallback(async (lat, lng, nextRadius) => {
    setLoading(true)
    setError('')
    try {
      const list = await nearbyShops(lat, lng, nextRadius)
      const safeList = Array.isArray(list) ? list : []
      setShops(safeList)
      setRates(await loadRates(safeList))
    } catch (err) {
      setError(err.message || 'Could not load nearby shops')
      toast(err.message || 'Could not load nearby shops')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleLocate = () => {
    if (!navigator.geolocation) {
      toast('Geolocation is not supported by this browser')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        setCoords(next)
        setLocating(false)
        loadNearby(next.lat, next.lng, radius)
      },
      (err) => {
        setLocating(false)
        toast(
          err.code === 1
            ? 'Location permission denied. Showing all shops.'
            : 'Could not get your location. Showing all shops.'
        )
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    )
  }

  const handleRadius = (value) => {
    const next = Number(value)
    setRadius(next)
    if (coords) loadNearby(coords.lat, coords.lng, next)
  }

  const handleShowAll = () => {
    setCoords(null)
    loadAll()
  }

  const sortedShops = useMemo(() => {
    if (!coords) return shops
    return [...shops].sort(
      (a, b) => Number(a.distance_km ?? Infinity) - Number(b.distance_km ?? Infinity)
    )
  }, [shops, coords])

  return (
    <div className="wrap">
      <div className="head">
        <h1 className="head-title">Print shops near you</h1>
        <p>
          {coords
            ? `Showing shops within ${radius} km of you. Queue shows how many orders are ahead.`
            : 'Sorted by distance. Queue shows how many orders are ahead.'}
        </p>
      </div>

      <div className="row" style={{ margin: '18px 0 28px' }}>
        <Button variant="mint" onClick={handleLocate} disabled={locating}>
          <span aria-hidden="true">📍</span>
          {locating ? 'Finding you…' : 'Use my location'}
        </Button>

        <div style={{ width: 160 }}>
          <Select
            id="rad"
            aria-label="Search radius"
            value={radius}
            onChange={(e) => handleRadius(e.target.value)}
            options={[
              { value: 2, label: 'Within 2 km' },
              { value: 5, label: 'Within 5 km' },
              { value: 10, label: 'Within 10 km' },
            ]}
          />
        </div>

        {coords && (
          <Button variant="white" size="small" onClick={handleShowAll}>
            Show all shops
          </Button>
        )}
      </div>

      <div style={{ paddingBottom: 'var(--s6)' }}>
        {loading && (
          <div style={{ display: 'grid', gap: 'var(--s3)' }} aria-busy="true" aria-label="Loading shops">
            <ShopCardSkeleton />
            <ShopCardSkeleton />
            <ShopCardSkeleton />
          </div>
        )}

        {!loading && error && (
          <EmptyState
            icon="📡"
            title="Could not load shops"
            text={error}
            action={
              <Button variant="violet" onClick={coords ? () => loadNearby(coords.lat, coords.lng, radius) : loadAll}>
                Try again
              </Button>
            }
          />
        )}

        {!loading && !error && sortedShops.length === 0 && (
          <EmptyState
            icon="🏪"
            title="No shops found here"
            text={
              coords
                ? 'Try a bigger radius, or show every shop we know about.'
                : 'No print shops are listed right now. Check back in a moment.'
            }
            action={
              <>
                {coords && (
                  <Button variant="violet" onClick={() => handleRadius(10)}>
                    Search within 10 km
                  </Button>
                )}
                <Button variant="white" onClick={handleShowAll}>
                  Refresh
                </Button>
              </>
            }
          />
        )}

        {!loading &&
          !error &&
          sortedShops.map((shop, i) => {
            const priceList = rates[shop.id]
            const distance = formatDistance(shop.distance_km)
            const open = shop.is_open !== false

            return (
              <div
                key={shop.id}
                className="card shop stg"
                style={{ '--d': `${i * 80}ms` }}
              >
                <div>
                  <div className="row" style={{ alignItems: 'center' }}>
                    <h3>{shop.name}</h3>
                    <Chip color={open ? 'm' : 'p'}>{open ? 'Open' : 'Closed'}</Chip>
                  </div>

                  <p className="mut" style={{ margin: '6px 0 10px' }}>
                    {shop.address}
                    {distance ? ` · ${distance} away` : ''}
                  </p>

                  <div className="row">
                    <Chip title="Live queue updates appear on the shop board">
                      Queue live
                    </Chip>
                    {priceList ? (
                      <>
                        <Chip>B/W {rupee(priceList.bw_per_page)}</Chip>
                        <Chip>Color {rupee(priceList.color_per_page)}</Chip>
                        <Chip>A3 {rupee(priceList.a3_per_page)}</Chip>
                      </>
                    ) : (
                      <Chip color="g">Rates unavailable</Chip>
                    )}
                    {shop.directions_url && (
                      <Button
                        variant="white"
                        size="small"
                        href={shop.directions_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Get directions
                      </Button>
                    )}
                  </div>
                </div>

                <Button
                  variant="violet"
                  disabled={!open}
                  onClick={() =>
                    navigate(`/order?shop=${shop.id}`, {
                      state: coords ? { coords } : undefined,
                    })
                  }
                >
                  {open ? 'Order here' : 'Closed'}
                </Button>
              </div>
            )
          })}
      </div>
    </div>
  )
}
