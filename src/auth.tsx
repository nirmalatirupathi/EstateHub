import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ApiError, apiRequest } from './lib/api'

export type User = { id: string; name: string; email: string; phone?: string }
type AuthContextValue = { user: User | null; loading: boolean; sessionExpired: boolean; setUser: (user: User | null) => void }

const AuthContext = createContext<AuthContextValue | null>(null)
const SESSION_MARKER = 'estatehub:session-present'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)

  function updateUser(nextUser: User | null) {
    setUser(nextUser)
    setSessionExpired(false)
    if (nextUser) window.localStorage.setItem(SESSION_MARKER, 'true')
    else window.localStorage.removeItem(SESSION_MARKER)
  }

  useEffect(() => {
    let active = true
    const hadSession = window.localStorage.getItem(SESSION_MARKER) === 'true'
    async function loadSession() {
      try {
        const result = await apiRequest<{ user: User }>('/auth/me')
        if (active) updateUser(result.user)
      } catch (cause) {
        if (active) {
          setUser(null)
          if (hadSession && cause instanceof ApiError && cause.status === 401) {
            setSessionExpired(true)
            window.localStorage.removeItem(SESSION_MARKER)
          }
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadSession()
    return () => { active = false }
  }, [])

  useEffect(() => {
    function handleExpiredSession() {
      setUser(null)
      setSessionExpired(true)
      window.localStorage.removeItem(SESSION_MARKER)
    }
    window.addEventListener('estatehub:session-expired', handleExpiredSession)
    return () => window.removeEventListener('estatehub:session-expired', handleExpiredSession)
  }, [])

  return <AuthContext.Provider value={{ user, loading, sessionExpired, setUser: updateUser }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within AuthProvider')
  return value
}
