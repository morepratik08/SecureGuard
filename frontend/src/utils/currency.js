export function formatInr(value) {
  const [wholePart, fractionPart = ''] = String(value ?? '0').split('.')
  const whole = BigInt(wholePart || '0').toLocaleString('en-IN')
  const fraction = fractionPart.padEnd(2, '0').slice(0, 2)
  return `₹${whole}.${fraction}`
}
