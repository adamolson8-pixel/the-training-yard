export const MAX_FILE_SIZE = 10 * 1024 * 1024
export const MAX_TRANSCRIPT = 200000

export function teamFileType(bytes) {
  const starts = signature => signature.every((value, index) => bytes[index] === value)
  if (starts([37, 80, 68, 70, 45])) return 'application/pdf'
  if (starts([255, 216, 255])) return 'image/jpeg'
  if (starts([137, 80, 78, 71, 13, 10, 26, 10])) return 'image/png'
  return ''
}
