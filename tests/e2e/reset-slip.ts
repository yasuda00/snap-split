import { createError, defineEventHandler, setResponseStatus } from 'h3'

export default defineEventHandler(async (event) => {
  const response = await fetch('https://fixture.invalid/reset-slip', { method: 'POST' })
  if (!response.ok) throw createError({ statusCode: 500 })
  setResponseStatus(event, 204)
  return null
})
