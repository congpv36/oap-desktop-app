let requested = false
const wakers = new Set<() => void>()

export const requestStop = () => {
  requested = true
  wakers.forEach((wake) => wake())
}

export const isStopRequested = () => requested

export const sleepUnlessStopped = (ms: number) =>
  new Promise<void>((resolve) => {
    if (requested) return resolve()
    const wake = () => {
      clearTimeout(timer)
      wakers.delete(wake)
      resolve()
    }
    const timer = setTimeout(wake, ms)
    wakers.add(wake)
  })
