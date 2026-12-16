const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ParameterCode,
  QaqcStatus,
  calculateUtilityRankingScore,
  calculateWqci,
  evaluateCompliance,
  isK8Discrepancy,
} = require('../dist/cjs/index.js');

test('evaluateCompliance enforces Group A thresholds', () => {
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.PH, value: 7.2 }), true);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.PH, value: 5.8 }), false);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.TURBIDITY, value: 2.0 }), true);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.TURBIDITY, value: 2.1 }), false);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.FREE_CHLORINE, value: 0.15 }), false);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.FREE_CHLORINE, value: 0.5 }), true);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.TOTAL_COLIFORM, value: 0 }), true);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.TOTAL_COLIFORM, value: 1 }), false);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.ODOR, textValue: 'Không có mùi lạ' }), true);
  assert.equal(evaluateCompliance({ parameterCode: ParameterCode.ODOR, textValue: 'Mùi clo nồng' }), false);
});

test('calculateWqci excludes non-VALID QA/QC records and handles missing data', () => {
  const empty = calculateWqci([
    { parameterCode: ParameterCode.PH, qaqcStatus: QaqcStatus.OUT_OF_RANGE, isCompliant: false },
    { parameterCode: ParameterCode.PH, qaqcStatus: QaqcStatus.MAINTENANCE, isCompliant: false },
  ]);
  assert.equal(empty.score, null);
  assert.equal(empty.status, 'NO_DATA');
  assert.equal(empty.excludedCount, 2);

  const mixed = calculateWqci([
    { parameterCode: ParameterCode.PH, qaqcStatus: QaqcStatus.VALID, isCompliant: true },
    { parameterCode: ParameterCode.TURBIDITY, qaqcStatus: QaqcStatus.VALID, isCompliant: true },
    { parameterCode: ParameterCode.FREE_CHLORINE, qaqcStatus: QaqcStatus.FLATLINE, isCompliant: false },
  ]);
  assert.equal(mixed.score, 100);
  assert.equal(mixed.status, 'GREEN');
  assert.equal(mixed.excludedCount, 1);
});

test('calculateUtilityRankingScore applies 50/20/20/10 weighting', () => {
  const result = calculateUtilityRankingScore({
    k1Wqci: 99,
    k4MttrHours: 2,
    k7ObligationPercent: 100,
    k8DiscrepancyRatePercent: 0,
  });
  assert.equal(result.totalScore, 99.5);
});

test('isK8Discrepancy flags diff > 2x device error margin', () => {
  const ok = isK8Discrepancy(ParameterCode.FREE_CHLORINE, 0.5, 0.58);
  assert.equal(ok.isWarning, false);
  const bad = isK8Discrepancy(ParameterCode.FREE_CHLORINE, 0.5, 0.65);
  assert.equal(bad.isWarning, true);
  assert.equal(bad.limit, 0.1);
});
