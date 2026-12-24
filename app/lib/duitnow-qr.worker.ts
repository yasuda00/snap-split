import { decodeDuitNowQrFromImageData } from '../utils/decode-duitnow-image'

self.addEventListener('message', (event: MessageEvent<Parameters<typeof decodeDuitNowQrFromImageData>[0]>) => {
  let rejected = false
  const payload = decodeDuitNowQrFromImageData(event.data, () => { rejected = true })
  self.postMessage({ payload, rejected })
})
