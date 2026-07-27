import { validateTableMatrix } from './tableMatrix.js'

const twoByThree = validateTableMatrix([[60, 61, 62], [70, 71, 72]], 2, 3)
if (twoByThree.length !== 2 || twoByThree.some((row) => row.length !== 3)) {
  throw new Error('Expected OSRM table matrix dimensions to be exactly [2][3].')
}

let rejected = false
try { validateTableMatrix([[60, 61, 62], [70, 71]], 2, 3) } catch { rejected = true }
if (!rejected) throw new Error('Matrix shape validation must reject a non-[2][3] response.')

console.log('OSRM table matrix dimension tests passed.')
