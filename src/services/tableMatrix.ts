export type TableValue = number | null

export function validateTableMatrix(matrix: TableValue[][] | undefined, sourceCount: number, destinationCount: number) {
  if (!matrix || matrix.length !== sourceCount || matrix.some((row) => row.length !== destinationCount)) {
    throw new Error(`Routing matrix shape mismatch. Expected [${sourceCount}][${destinationCount}].`)
  }
  return matrix
}

export function mergeTableMatrices(matrices: TableValue[][][], sourceCount: number) {
  if (!matrices.length) return Array.from({ length: sourceCount }, () => [])
  return Array.from({ length: sourceCount }, (_, sourceIndex) => matrices.flatMap((matrix) => matrix[sourceIndex]))
}
