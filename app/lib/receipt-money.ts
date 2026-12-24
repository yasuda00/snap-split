const ringgit = new Intl.NumberFormat('en-MY', { style: 'currency', currency: 'MYR' })

export function formatRinggit(sen: number) {
  return ringgit.format(sen / 100)
}
