import { decodeDuitNowQrFromImageData } from '../utils/decode-duitnow-image'

self.addEventListener('message', (event: MessageEvent<Parameters<typeof decodeDuitNowQrFromImageData>[0]>) => {
  self.postMessage(decodeDuitNowQrFromImageData(event.data))
})
