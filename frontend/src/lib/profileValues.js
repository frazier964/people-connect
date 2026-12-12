export function normalizeUsername(value = '') {
  return value.trim().replace(/^@/, '').toLowerCase()
}

export function isValidUsername(value) {
  return /^[a-z0-9][a-z0-9._-]{2,99}$/.test(value)
}

export function parseCommaSeparatedList(value = '') {
  return [...new Set(value.split(/[,\n]/).map((item) => item.trim()).filter(Boolean))].slice(0, 20)
}
