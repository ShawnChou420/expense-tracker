import { useEffect, useState } from 'react'
import { todayRepository } from '../repositories/todayRepository.js'
import { apiRequest, authToken } from '../services/authSession.js'
import type { Journal, Photo } from './components/Timeline'

type Month = { month: string; journals: Journal[]; photos: Photo[]; failed: boolean }

async function read(month: string): Promise<Month> {
  const [journals, photos] = await Promise.allSettled([
    todayRepository.month(month) as Promise<Journal[]>,
    authToken.value
      ? (apiRequest('/media?month=' + month) as Promise<{ items?: Photo[] }>)
      : Promise.resolve({ items: [] }),
  ])
  // 相簿沒有啟用時後端回 404／503，不算載入失敗
  const noAlbum = photos.status === 'rejected' && [404, 503].includes(photos.reason?.status)
  return {
    month,
    journals: journals.status === 'fulfilled' ? journals.value : [],
    photos: photos.status === 'fulfilled' ? photos.value.items || [] : [],
    failed: journals.status === 'rejected' || (photos.status === 'rejected' && !noAlbum),
  }
}

/** 某個月的日記摘要與照片。回到 App 時會員會重新讀取。 */
export function useMonthRecords(month: string) {
  const [data, setData] = useState<Month | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    void read(month).then((next) => active && setData(next))
    return () => {
      active = false
    }
  }, [month, version])
  useEffect(() => {
    const resume = () => {
      if (!document.hidden && authToken.value) setVersion((value) => value + 1)
    }
    document.addEventListener('visibilitychange', resume)
    return () => document.removeEventListener('visibilitychange', resume)
  }, [])
  // 換月時不顯示上個月的內容
  const current = data?.month === month ? data : null
  return {
    journals: current?.journals ?? [],
    photos: current?.photos ?? [],
    failed: current?.failed ?? false,
    refresh: () => setVersion((value) => value + 1),
  }
}
