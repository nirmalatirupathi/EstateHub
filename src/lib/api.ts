export type ApiResponse<T> = { data?: T; message?: string }

const API_URL = import.meta.env.VITE_API_URL ?? ''

export class ApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers)
  if (!(options.body instanceof FormData) && options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(`${API_URL}/api${path}`, {
    ...options,
    credentials: 'include',
    headers,
  })
  let result: ApiResponse<T>
  try {
    result = await response.json() as ApiResponse<T>
  } catch {
    throw new Error(response.ok ? 'The server returned an invalid response.' : 'The server could not complete that request.')
  }
  if (!response.ok) {
    if (response.status === 401 && !/^\/auth\/(login|register|me|logout)$/.test(path)) {
      window.dispatchEvent(new Event('estatehub:session-expired'))
    }
    throw new ApiError(result.message || 'Something went wrong. Please try again.', response.status)
  }
  return result.data as T
}
