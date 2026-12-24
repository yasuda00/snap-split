import { decodeDuitNowQrFromImageData } from '../utils/decode-duitnow-image'

self.addEventListener('message', (event: MessageEvent<Parameters<typeof decodeDuitNowQrFromImageData>[0]>) => {
  const checks = new Set<string>()
  const payload = decodeDuitNowQrFromImageData(event.data, check => { checks.add(check) })
  self.postMessage({ payload, checks: [...checks] })
})
