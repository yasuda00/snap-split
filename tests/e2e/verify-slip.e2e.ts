import { createServer } from 'node:http'
import { expect, test, type BrowserContext, type WebSocketRoute } from '@playwright/test'

const lin = '0bf476b4-f85d-4f24-8ce4-b34097882abc'
const mel = '35b30db7-cbbe-4cf6-98de-fdceade61155'
const token = '5f65bb61-aaaa-4fed-a89a-bbb8af2f0aa8'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jV1sAAAAASUVORK5CYII=', 'base64')

async function connect(context: BrowserContext, guestId: string, nickname: string, paymentToken: string, sockets: Set<WebSocketRoute>) {
  await context.addInitScript(({ guestId, nickname, paymentToken }) => {
    if (window !== window.top) return
    localStorage.setItem('snap_guest_profile', JSON.stringify({ guestId, nickname, color: '#0f766e' }))
    localStorage.setItem(`snap_payment_e2emkn_${guestId}`, paymentToken)
  }, { guestId, nickname, paymentToken })
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await context.routeWebSocket(/wss?:\/\/(?:[^/]+\.)?liveblocks\.io\//, socket => {
    sockets.add(socket)
    socket.onClose(() => sockets.delete(socket))
    socket.onMessage(message => { if (message === 'ping') socket.send('pong') })
    socket.send(JSON.stringify({ type: 104, actor: sockets.size, nonce: 'fixture', scopes: ['*:read', 'room:presence:write'], users: {}, meta: {} }))
  })
  const page = await context.newPage()
  await page.goto('/split/e2e-makan')
  await expect(page.getByRole('heading', { name: 'E2E Makan' })).toBeVisible()
  return page
}

test('shows an inline rejection, then marks the share paid across two screens', async ({ browser, request }) => {
  expect((await request.post('/api/e2e/reset-slip')).status()).toBe(204)
  expect(await (await request.get('/api/rooms/e2emkn')).json()).toMatchObject({
    shares: [{ guestId: lin, status: 'unpaid' }, { guestId: mel, status: 'unpaid' }],
  })
  const sockets = new Set<WebSocketRoute>()
  const relay = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const event = JSON.parse(Buffer.concat(chunks).toString())
    for (const socket of sockets) socket.send(JSON.stringify({ type: 103, actor: -1, event }))
    res.writeHead(204).end()
  })
  await new Promise<void>((resolve, reject) => relay.once('error', reject).listen(3198, '127.0.0.1', resolve))
  const payerContext = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const friendContext = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  const melToken = '33865dbc-7e18-40cf-876e-2fe1daed1d75'
  try {
    const payer = await connect(payerContext, lin, 'Lin', token, sockets)
    const friend = await connect(friendContext, mel, 'Mel', melToken, sockets)
    await expect.poll(() => sockets.size).toBe(2)
    await friend.getByRole('button', { name: 'Close', exact: true }).click()
    const friendRow = friend.getByRole('button', { name: /Lin.*Unpaid/ })
    await expect(friendRow).toBeVisible()
    const drawer = payer.getByRole('dialog')
    const showQr = drawer.getByAltText('Original host DuitNow QR')
    const room = await (await request.get('/api/rooms/e2emkn')).json()
    await expect(showQr).toHaveAttribute('src', room.duitnowQrDataUrl)
    await expect(drawer.getByText('auto-filled', { exact: false })).toHaveCount(0)
    await expect(drawer.getByRole('button', { name: /Copy RM.*12\.34/ })).toBeVisible()
    const picker = drawer.getByLabel('Upload Receipt to Auto-Verify')
    const image = { name: 'transfer.png', mimeType: 'image/png', buffer: png }
    await picker.setInputFiles(image)
    await expect(drawer.getByRole('alert')).toHaveText('The transfer amount does not match your exact share.')
    // The committed POST must update the payer even if their follow-up reads fail.
    await payer.route('**/api/rooms/e2emkn', route => route.fulfill({ status: 503 }))
    await picker.setInputFiles(image)
    await expect(drawer.getByText(/Paid ✅ · #\.\.\.1234/)).toBeVisible()
    await expect(friend.getByRole('button', { name: /Lin.*Paid ✅/ })).toBeVisible()
    await expect(friend.getByText(/Lin paid RM.*12\.34/)).toBeVisible()
    await payer.unroute('**/api/rooms/e2emkn')
    await payer.reload()
    await expect(payer.getByRole('dialog').getByText(/Paid ✅ · #\.\.\.1234/)).toBeVisible()

    const duplicate = await request.post('/api/rooms/e2emkn/verify-slip', {
      headers: { 'x-guest-id': mel, authorization: `Bearer ${melToken}` },
      multipart: { image: { name: 'transfer.webp', mimeType: 'image/webp', buffer: Buffer.from('524946460000000057454250', 'hex') } },
    })
    expect(duplicate.status()).toBe(409)
    expect(await duplicate.json()).toMatchObject({ data: { code: 'SLIP_ALREADY_USED' } })
  } finally {
    await Promise.all([payerContext.close(), friendContext.close()])
    await new Promise<void>((resolve, reject) => relay.close(error => error ? reject(error) : resolve()))
  }
})
