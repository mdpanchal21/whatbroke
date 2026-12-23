'use client'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

const EVERY_MS = 15_000

/** Loads the page's data again every 15 seconds, only while it is `on` and the tab is visible. */
export function useAutoRefresh(on: boolean) {
  const router = useRouter()
  useEffect(() => {
    if (!on) return
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, EVERY_MS)
    return () => clearInterval(timer)
  }, [on, router])
}
