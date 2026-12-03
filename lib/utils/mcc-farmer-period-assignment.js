function resolveEffectiveFarmerAssignments(assignments, ownerUserId, collectorId) {
  const byFarmerId = new Map();

  for (const assignment of assignments || []) {
    const farmerId = Number(assignment.id);
    const assignmentOwnerId = Number(assignment.ownerUserId);
    const assignedCollectorId = Number(assignment.mccCollectorId);

    if (assignmentOwnerId !== Number(ownerUserId)) {
      throw Object.assign(new Error('A farmer assignment belongs to another MCC.'), {
        statusCode: 403,
        code: 'MCC_FARMER_OWNER_MISMATCH',
      });
    }

    if (!Number.isSafeInteger(farmerId) || !Number.isSafeInteger(assignedCollectorId)) {
      throw Object.assign(new Error('The effective farmer assignment is invalid.'), {
        statusCode: 409,
        code: 'MCC_FARMER_ASSIGNMENT_INVALID',
      });
    }

    const existing = byFarmerId.get(farmerId);
    if (existing && existing.collectorId !== assignedCollectorId) {
      throw Object.assign(new Error('A farmer has conflicting Collector assignments on the period end date.'), {
        statusCode: 409,
        code: 'MCC_FARMER_ASSIGNMENT_CONFLICT',
      });
    }
    if (!existing) byFarmerId.set(farmerId, { collectorId: assignedCollectorId, assignment });
  }

  return Array.from(byFarmerId.values())
    .filter(({ collectorId: assignedCollectorId }) => assignedCollectorId === Number(collectorId))
    .map(({ assignment }) => assignment)
    .sort((a, b) => (
      String(a.name || '').trim().localeCompare(String(b.name || '').trim(), undefined, { sensitivity: 'base' })
      || Number(a.id) - Number(b.id)
    ));
}

module.exports = { resolveEffectiveFarmerAssignments };
