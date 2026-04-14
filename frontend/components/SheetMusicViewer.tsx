'use client'

import { useEffect, useRef, useState } from 'react'

export default function SheetMusicViewer({ url }: { url: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!containerRef.current) return
    const el = containerRef.current
    // Clear previous render
    el.innerHTML = ''
    setLoading(true)
    setError('')

    import('opensheetmusicdisplay').then(({ OpenSheetMusicDisplay }) => {
      const osmd = new OpenSheetMusicDisplay(el, {
        autoResize: true,
        backend: 'svg',
        drawTitle: false,
        drawComposer: false,
      })
      osmd
        .load(url)
        .then(() => {
          osmd.render()
          setLoading(false)
        })
        .catch((err: unknown) => {
          console.error('[OSMD] render error:', err)
          setError('악보 렌더링에 실패했습니다')
          setLoading(false)
        })
    })
  }, [url])

  return (
    <div className="bg-white rounded-lg p-4 min-h-32">
      {loading && (
        <p className="text-gray-400 text-sm text-center py-8">악보 로딩 중...</p>
      )}
      {error && (
        <p className="text-red-500 text-sm text-center py-8">{error}</p>
      )}
      <div ref={containerRef} />
    </div>
  )
}
