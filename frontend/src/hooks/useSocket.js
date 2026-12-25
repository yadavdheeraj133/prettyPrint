import { useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import { BASE_URL } from '../api/client'

/**
 * Opens an authenticated Socket.io connection (httpOnly cookie + credentials).
 * Returns the socket instance once connected/created so pages can attach listeners.
 */
export function useSocket(enabled = true) {
  const [socket, setSocket] = useState(null)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    if (!enabled) return undefined

    const instance = io(BASE_URL, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
    })

    setSocket(instance)

    const onConnect = () => setConnected(true)
    const onDisconnect = () => setConnected(false)
    const onError = () => setConnected(false)

    instance.on('connect', onConnect)
    instance.on('disconnect', onDisconnect)
    instance.on('connect_error', onError)

    return () => {
      instance.off('connect', onConnect)
      instance.off('disconnect', onDisconnect)
      instance.off('connect_error', onError)
      instance.disconnect()
      setSocket(null)
      setConnected(false)
    }
  }, [enabled])

  return { socket, connected }
}
