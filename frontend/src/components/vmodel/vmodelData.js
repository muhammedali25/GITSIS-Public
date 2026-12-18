import { REQ_TYPE, TEST_TYPE } from '../../utils/constants.js'
import { TEST_VERIFICATION, testVerificationOf } from '../../utils/testVerification.js'

export const V_PAIRS = Object.freeze([
  { req: 'requirement', test: 'test', reqTypes: [REQ_TYPE.GENERIC], testType: TEST_TYPE.GENERIC },
])

export function buildVModelData(requirements = [], testCases = []) {
  const pairs = V_PAIRS.map((p) => {
    const reqCount = requirements.filter((r) => p.reqTypes.includes(r.type)).length
    const tests = testCases.filter((tc) => tc.type === p.testType)
    const verified = tests.filter((tc) => testVerificationOf(tc) === TEST_VERIFICATION.PASSED)
    return {
      id: p.req,
      reqLevel: p.req,
      testLevel: p.test,
      reqCount,
      testCount: tests.length,
      verified: verified.length,
    }
  })
  const testTotal = testCases.length
  const verifiedTotal = testCases.filter(
    (tc) => testVerificationOf(tc) === TEST_VERIFICATION.PASSED,
  ).length
  return { pairs, plan: { testTotal, verifiedTotal } }
}
