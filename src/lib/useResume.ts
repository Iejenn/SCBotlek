import { useEffect, useState } from 'react'

// Teller die ophoogt als je terugkomt in de app (tabblad/app weer zichtbaar,
// na minstens 20 seconden weg). Zet hem in de afhankelijkheden van een
// laad-effect, dan haalt de pagina vanzelf verse gegevens op.
export function useResumeKey(): number {
  const [key, setKey] = useState(0)
  useEffect(() => {
    let hiddenAt = 0
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > 20_000) setKey((k) => k + 1)
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])
  return key
}
