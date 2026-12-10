export const DEFAULT_BUSINESS_NAME = 'HeelToe'

const LEGACY_BUSINESS_NAME = 'sepatu kinclong'

export function getBusinessName(info) {
  const configuredName = String(info?.business_name ?? '').trim()
  const normalizedName = configuredName.toLowerCase()

  if (
    !normalizedName ||
    normalizedName === LEGACY_BUSINESS_NAME ||
    normalizedName === 'heeltoe'
  ) {
    return DEFAULT_BUSINESS_NAME
  }

  return configuredName
}

export function normalizeBusinessCopy(value, info) {
  if (typeof value !== 'string') return ''

  return value.replace(/Sepatu Kinclong/gi, getBusinessName(info))
}