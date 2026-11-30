const mccRepository = require('../repositories/mccRepository.js');
const { getHalfMonthDateRange, getMonthDateRange } = require('../utils/accounting-period.js');

const badRequest = (msg) => Object.assign(new Error(msg), { statusCode: 400 });
const notFound = (msg) => Object.assign(new Error(msg), { statusCode: 404 });

const round2 = (val) => Number(Number(val || 0).toFixed(2));

function getPeriodDates(year, month, periodType) {
  const y = Number(year);
  const m = Number(month);
  if (!y || y < 2000 || y > 2100) throw badRequest('Valid year is required (2000-2100).');
  if (!m || m < 1 || m > 12) throw badRequest('Valid month is required (1-12).');

  if (periodType === 'first-half') {
    const range = getHalfMonthDateRange(y, m, 'first-half');
    return { startDate: range.startDate, endDate: range.endDate };
  } else if (periodType === 'second-half') {
    const range = getHalfMonthDateRange(y, m, 'second-half');
    return { startDate: range.startDate, endDate: range.endDate };
  } else if (periodType === 'monthly') {
    const range = getMonthDateRange(y, m);
    return { startDate: range.startDate, endDate: range.endDate };
  }
  throw badRequest('Invalid periodType. Expected first-half, second-half, or monthly.');
}

const mccService = {
  // Settings
  async getSettings({ ownerUserId, repository = mccRepository }) {
    return repository.getSettings(Number(ownerUserId));
  },

  async updateSettings({ ownerUserId, input, repository = mccRepository }) {
    const current = await repository.getSettings(Number(ownerUserId));
    const accountingMode = ['MODE_A', 'MODE_B'].includes(input.accountingMode) ? input.accountingMode : current.accountingMode;
    const merged = {
      ...current,
      ...input,
      baseMilkPrice: input.baseMilkPrice !== undefined ? Number(input.baseMilkPrice) : current.baseMilkPrice,
      additionalRate: input.additionalRate !== undefined ? Number(input.additionalRate) : current.additionalRate,
      transportRate: input.transportRate !== undefined ? Number(input.transportRate) : current.transportRate,
      accountingMode,
      farmerAccountingEnabled: accountingMode === 'MODE_B',
    };
    return repository.upsertSettings(Number(ownerUserId), merged);
  },

  // Collectors
  async listCollectors({ ownerUserId, search = '', status = '', repository = mccRepository }) {
    return repository.listCollectors(Number(ownerUserId), { search, status });
  },

  async createCollector({ ownerUserId, input, repository = mccRepository }) {
    if (!input.name || !input.name.trim()) throw badRequest("Izina ry'umucunda rirakenewe (Collector name is required).");
    const code = input.collectorCode && input.collectorCode.trim()
      ? input.collectorCode.trim().toUpperCase()
      : `COL-${String(Date.now()).slice(-4)}`;
    return repository.createCollector(Number(ownerUserId), {
      ...input,
      collectorCode: code,
      name: input.name.trim(),
    });
  },

  async updateCollector({ ownerUserId, id, input, repository = mccRepository }) {
    const updated = await repository.updateCollector(Number(ownerUserId), Number(id), input);
    if (!updated) throw notFound('Collector not found.');
    return updated;
  },

  async getCollector({ ownerUserId, id, repository = mccRepository }) {
    const c = await repository.getCollectorById(Number(ownerUserId), Number(id));
    if (!c) throw notFound('Collector not found.');
    return c;
  },

  async createCollectorsBulk({ ownerUserId, collectors = [], repository = mccRepository }) {
    if (!Array.isArray(collectors) || collectors.length === 0) {
      throw badRequest('collectors array is required.');
    }
    const sanitized = collectors.map((c, idx) => ({
      ...c,
      name: (c.name || '').trim(),
      collectorCode: c.collectorCode && c.collectorCode.trim()
        ? c.collectorCode.trim().toUpperCase()
        : `COL-${String(Date.now() + idx).slice(-4)}`,
      customPricePerLiter: c.customPricePerLiter !== undefined && c.customPricePerLiter !== null && c.customPricePerLiter !== '' ? Number(c.customPricePerLiter) : null,
      customAdditionalRate: c.customAdditionalRate !== undefined && c.customAdditionalRate !== null && c.customAdditionalRate !== '' ? Number(c.customAdditionalRate) : null,
    }));
    return repository.createCollectorsBulk(Number(ownerUserId), sanitized);
  },

  // Farmers (Mode B)
  async listFarmers({ ownerUserId, collectorId = null, search = '', limit = 50, offset = 0, repository = mccRepository }) {
    return repository.listFarmers(Number(ownerUserId), {
      collectorId: collectorId ? Number(collectorId) : null,
      search,
      limit: Math.min(Number(limit) || 50, 100),
      offset: Number(offset) || 0,
    });
  },

  async createFarmer({ ownerUserId, input, repository = mccRepository }) {
    if (!input.name || !input.name.trim()) throw badRequest("Izina ry'umworozi rirakenewe (Farmer name is required).");
    if (!input.mccCollectorId) throw badRequest("Umucunda aracyenewe (Assigned collector is required).");
    const code = input.farmerCode && input.farmerCode.trim()
      ? input.farmerCode.trim().toUpperCase()
      : `FAR-${String(Date.now()).slice(-4)}`;
    return repository.createFarmer(Number(ownerUserId), {
      ...input,
      mccCollectorId: Number(input.mccCollectorId),
      farmerCode: code,
      name: input.name.trim(),
    });
  },

  async updateFarmer({ ownerUserId, id, input, repository = mccRepository }) {
    const updated = await repository.updateFarmer(Number(ownerUserId), Number(id), input);
    if (!updated) throw notFound('Farmer not found.');
    return updated;
  },

  async createFarmersBulk({ ownerUserId, farmers = [], defaultCollectorId = null, repository = mccRepository }) {
    if (!Array.isArray(farmers) || farmers.length === 0) {
      throw badRequest('farmers array is required.');
    }
    const sanitized = farmers.map((f, idx) => ({
      ...f,
      name: (f.name || '').trim(),
      mccCollectorId: Number(f.mccCollectorId || defaultCollectorId),
      farmerCode: f.farmerCode && f.farmerCode.trim()
        ? f.farmerCode.trim().toUpperCase()
        : `FAR-${String(Date.now() + idx).slice(-4)}`,
    })).filter((f) => f.name && f.mccCollectorId);

    if (sanitized.length === 0) {
      throw badRequest('No valid farmers to import. Each farmer must have a name and assigned collector.');
    }
    return repository.createFarmersBulk(Number(ownerUserId), sanitized);
  },

  // Daily Milk
  async listDailyMilk({ ownerUserId, date = null, startDate = null, endDate = null, collectorId = null, farmerId = null, repository = mccRepository }) {
    return repository.listDailyMilk(Number(ownerUserId), {
      date,
      startDate,
      endDate,
      collectorId: collectorId ? Number(collectorId) : null,
      farmerId: farmerId ? Number(farmerId) : null,
    });
  },

  async recordDailyMilk({ ownerUserId, actorId, input, repository = mccRepository }) {
    if (!input.mccCollectorId) throw badRequest('mccCollectorId is required.');
    if (!input.recordDate) throw badRequest('recordDate is required (YYYY-MM-DD).');

    // Retrieve default prices if not provided
    const settings = await repository.getSettings(Number(ownerUserId));
    const collector = await repository.getCollectorById(Number(ownerUserId), Number(input.mccCollectorId));
    const pricePerLiter = input.pricePerLiter !== undefined && input.pricePerLiter !== null && input.pricePerLiter !== ''
      ? Number(input.pricePerLiter)
      : (collector?.customPricePerLiter || settings.baseMilkPrice || 400);
    const additionalRate = input.additionalRate !== undefined && input.additionalRate !== null && input.additionalRate !== ''
      ? Number(input.additionalRate)
      : (collector?.customAdditionalRate || settings.additionalRate || 0);

    const record = await repository.recordDailyMilk(Number(ownerUserId), {
      ...input,
      pricePerLiter,
      additionalRate,
    });

    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'DAILY_MILK',
      entityId: record.id,
      action: 'CREATED',
      newData: record,
    });

    return record;
  },

  async updateDailyMilk({ ownerUserId, actorId, id, input, reason = 'Correction', repository = mccRepository }) {
    const existing = await repository.listDailyMilk(Number(ownerUserId), { collectorId: null });
    const prev = existing.find((r) => Number(r.id) === Number(id));
    if (!prev) throw notFound('Daily milk record not found.');

    const updated = await repository.updateDailyMilk(Number(ownerUserId), Number(id), input);
    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'DAILY_MILK',
      entityId: id,
      action: 'UPDATED',
      reason,
      previousData: prev,
      newData: updated,
    });
    return updated;
  },

  async voidDailyMilk({ ownerUserId, actorId, id, reason, repository = mccRepository }) {
    if (!reason || !reason.trim()) throw badRequest('Impamvu yo gutesha agaciro irakenewe (Void reason is required).');
    const voided = await repository.voidDailyMilk(Number(ownerUserId), Number(id), reason.trim());
    if (!voided) throw notFound('Daily milk record not found.');

    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'DAILY_MILK',
      entityId: id,
      action: 'VOIDED',
      reason: reason.trim(),
    });
    return voided;
  },

  async batchRecordDailyMilk({ ownerUserId, actorId, recordDate, collectorId, records = [], repository = mccRepository }) {
    if (!recordDate) throw badRequest('recordDate is required (YYYY-MM-DD).');
    if (!collectorId) throw badRequest('collectorId is required.');
    if (!Array.isArray(records) || records.length === 0) {
      throw badRequest('records array is required.');
    }

    const settings = await repository.getSettings(Number(ownerUserId));
    const collector = await repository.getCollectorById(Number(ownerUserId), Number(collectorId));
    const defaultPrice = collector?.customPricePerLiter || settings?.baseMilkPrice || 400;
    const defaultAddRate = collector?.customAdditionalRate || settings?.additionalRate || 0;

    const sanitizedRecords = records.map((r) => ({
      ...r,
      mccFarmerId: r.mccFarmerId ? Number(r.mccFarmerId) : null,
      morningLiters: Number(r.morningLiters || 0),
      eveningLiters: Number(r.eveningLiters || 0),
      pricePerLiter: r.pricePerLiter !== undefined && r.pricePerLiter !== null && r.pricePerLiter !== ''
        ? Number(r.pricePerLiter)
        : defaultPrice,
      additionalRate: r.additionalRate !== undefined && r.additionalRate !== null && r.additionalRate !== ''
        ? Number(r.additionalRate)
        : defaultAddRate,
      deductionsAmount: Number(r.deductionsAmount || 0),
      notes: r.notes || null,
      reason: r.reason || 'Batch spreadsheet entry',
    }));

    return repository.batchRecordDailyMilk(Number(ownerUserId), Number(actorId), {
      recordDate,
      collectorId: Number(collectorId),
      records: sanitizedRecords,
    });
  },

  async getMilkAuditLogs({ ownerUserId, milkId, repository = mccRepository }) {
    if (!milkId) throw badRequest('milkId is required.');
    return repository.getMilkAuditLogs(Number(ownerUserId), Number(milkId));
  },

  // Financials (Deductions & Adjustments)
  async listFinancials({ ownerUserId, collectorId = null, farmerId = null, startDate = null, endDate = null, category = null, repository = mccRepository }) {
    return repository.listFinancials(Number(ownerUserId), {
      collectorId: collectorId ? Number(collectorId) : null,
      farmerId: farmerId ? Number(farmerId) : null,
      startDate,
      endDate,
      category,
    });
  },

  async recordFinancial({ ownerUserId, actorId, input, repository = mccRepository }) {
    if (!input.mccCollectorId) throw badRequest('mccCollectorId is required.');
    if (!input.recordDate) throw badRequest('recordDate is required.');
    if (!input.periodStart || !input.periodEnd) throw badRequest('periodStart and periodEnd are required.');
    if (!input.category || !input.category.trim()) throw badRequest('category is required.');
    if (!input.amount || Number(input.amount) <= 0) throw badRequest('amount must be greater than 0.');

    const fin = await repository.recordFinancial(Number(ownerUserId), input);
    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'FINANCIAL_RECORD',
      entityId: fin.id,
      action: 'CREATED',
      newData: fin,
    });
    return fin;
  },

  async deleteFinancial({ ownerUserId, actorId, id, repository = mccRepository }) {
    const success = await repository.deleteFinancial(Number(ownerUserId), Number(id));
    if (!success) throw notFound('Financial record not found.');
    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'FINANCIAL_RECORD',
      entityId: id,
      action: 'DELETED',
    });
    return { deleted: true };
  },

  // 15-day Ukwezi & Period Calculation
  async calculatePeriodData({ ownerUserId, periodType, year, month, includeFarmers = false, repository = mccRepository }) {
    const { startDate, endDate } = getPeriodDates(year, month, periodType);
    const settings = await repository.getSettings(Number(ownerUserId));
    const collectors = await repository.listCollectors(Number(ownerUserId));
    const milkRecords = await repository.listDailyMilk(Number(ownerUserId), { startDate, endDate });
    const validMilk = milkRecords.filter((m) => m.status === 'valid');
    const financials = await repository.listFinancials(Number(ownerUserId), { startDate, endDate });

    const EJOHEZA_RATE = 50;

    // Farmer breakdown (independent Ejoheza calculation per farmer)
    let farmerSummaries = [];
    if (settings.farmerAccountingEnabled || settings.accountingMode === 'MODE_B' || includeFarmers) {
      const farmers = (await repository.listFarmers(Number(ownerUserId), { limit: 10000 })).data;
      farmerSummaries = farmers.map((f) => {
        const fMilk = validMilk.filter((m) => Number(m.mccFarmerId) === Number(f.id));
        const fFin = financials.filter((fin) => Number(fin.mccFarmerId) === Number(f.id));

        const morningLiters = round2(fMilk.reduce((sum, m) => sum + Number(m.morningLiters || 0), 0));
        const eveningLiters = round2(fMilk.reduce((sum, m) => sum + Number(m.eveningLiters || 0), 0));
        const totalLiters = round2(fMilk.reduce((sum, m) => sum + Number(m.totalLiters || 0), 0));

        const price = Number(settings.baseMilkPrice || 400);
        const gross = round2(totalLiters * price);

        // Permanent Ejoheza deduction: independent per farmer, 50 RWF/L on farmer's own valid litres
        const ejohezaRate = EJOHEZA_RATE;
        const ejohezaAmount = round2(totalLiters * ejohezaRate);

        const otherFin = fFin.filter((fin) => String(fin.category || '').trim().toLowerCase() !== 'ejoheza');
        const otherDeductionsAmount = round2(otherFin.reduce((sum, fin) => sum + Number(fin.amount || 0), 0));

        const deductions = round2(otherDeductionsAmount + ejohezaAmount);
        const net = round2(gross - deductions);

        return {
          farmerId: f.id,
          farmerCode: f.farmerCode,
          farmerName: f.name,
          nationalId: f.nationalId,
          phone: f.phone,
          bankName: f.bankName,
          accountNumber: f.accountNumber,
          collectorId: f.mccCollectorId,
          collectorName: f.collectorName,
          morningLiters,
          eveningLiters,
          totalLiters,
          pricePerLiter: price,
          grossAmount: gross,
          ejohezaRate,
          ejohezaAmount,
          otherDeductionsAmount,
          deductionsAmount: deductions,
          netAmount: net,
          amountPaid: 0,
          remainingBalance: net,
        };
      });
    }

    const collectorSummaries = collectors.map((col) => {
      const colMilk = validMilk.filter((m) => Number(m.mccCollectorId) === Number(col.id));
      const colFin = financials.filter((f) => Number(f.mccCollectorId) === Number(col.id) && !f.mccFarmerId);

      const morningLiters = round2(colMilk.reduce((sum, m) => sum + Number(m.morningLiters || 0), 0));
      const eveningLiters = round2(colMilk.reduce((sum, m) => sum + Number(m.eveningLiters || 0), 0));
      const totalLiters = round2(colMilk.reduce((sum, m) => sum + Number(m.totalLiters || 0), 0));

      const price = Number(col.customPricePerLiter !== null && col.customPricePerLiter !== undefined && col.customPricePerLiter !== '' ? col.customPricePerLiter : (settings.baseMilkPrice || 400));
      const addRate = Number(col.customAdditionalRate !== null && col.customAdditionalRate !== undefined && col.customAdditionalRate !== '' ? col.customAdditionalRate : (settings.additionalRate || 0));
      const gross = round2(totalLiters * (price + addRate));

      // Permanent Ejoheza deduction rule: 50 RWF per litre based on valid recorded litres
      const ejohezaRate = EJOHEZA_RATE;
      const ejohezaAmount = round2(totalLiters * ejohezaRate);

      // Other deductions from financial records (filter out manual ejoheza entries to prevent double counting)
      const otherFin = colFin.filter((f) => String(f.category || '').trim().toLowerCase() !== 'ejoheza');
      const otherDeductionsAmount = round2(otherFin.reduce((sum, f) => sum + Number(f.amount || 0), 0));

      const deductions = round2(otherDeductionsAmount + ejohezaAmount);
      const net = round2(gross - deductions);

      const assignedFarmersCount = farmerSummaries.filter((f) => Number(f.collectorId) === Number(col.id)).length;

      return {
        collectorId: col.id,
        collectorCode: col.collectorCode,
        collectorName: col.name,
        nationalId: col.nationalId,
        phone: col.phone,
        bankName: col.bankName,
        accountNumber: col.accountNumber,
        morningLiters,
        eveningLiters,
        totalLiters,
        pricePerLiter: price,
        additionalRate: addRate,
        grossAmount: gross,
        ejohezaRate,
        ejohezaAmount,
        otherDeductionsAmount,
        deductionsAmount: deductions,
        netAmount: net,
        amountPaid: 0,
        remainingBalance: net,
        paymentStatus: 'Draft',
        deliveryDaysCount: new Set(colMilk.map((m) => m.recordDate)).size,
        assignedFarmersCount,
      };
    });

    const totalVolume = round2(collectorSummaries.reduce((sum, c) => sum + c.totalLiters, 0));
    const totalGross = round2(collectorSummaries.reduce((sum, c) => sum + c.grossAmount, 0));
    const totalEjoheza = round2(collectorSummaries.reduce((sum, c) => sum + c.ejohezaAmount, 0));
    const totalOtherDeductions = round2(collectorSummaries.reduce((sum, c) => sum + c.otherDeductionsAmount, 0));
    const totalDeductions = round2(collectorSummaries.reduce((sum, c) => sum + c.deductionsAmount, 0));
    const totalNet = round2(collectorSummaries.reduce((sum, c) => sum + c.netAmount, 0));

    // Farmer-level totals calculated independently (never combined into collector totals)
    const totalFarmerVolume = round2(farmerSummaries.reduce((sum, f) => sum + f.totalLiters, 0));
    const totalFarmerGross = round2(farmerSummaries.reduce((sum, f) => sum + f.grossAmount, 0));
    const totalFarmerEjoheza = round2(farmerSummaries.reduce((sum, f) => sum + f.ejohezaAmount, 0));
    const totalFarmerOtherDeductions = round2(farmerSummaries.reduce((sum, f) => sum + f.otherDeductionsAmount, 0));
    const totalFarmerDeductions = round2(farmerSummaries.reduce((sum, f) => sum + f.deductionsAmount, 0));
    const totalFarmerNet = round2(farmerSummaries.reduce((sum, f) => sum + f.netAmount, 0));

    return {
      periodType,
      year: Number(year),
      month: Number(month),
      startDate,
      endDate,
      settings,
      collectors: collectorSummaries,
      farmers: farmerSummaries,
      totalVolume,
      totalGross,
      totalEjoheza,
      totalOtherDeductions,
      totalDeductions,
      totalNet,
      totalFarmerVolume,
      totalFarmerGross,
      totalFarmerEjoheza,
      totalFarmerOtherDeductions,
      totalFarmerDeductions,
      totalFarmerNet,
      totalPaid: 0,
      outstandingBalance: totalNet,
    };
  },

  async getPeriodSummary({ ownerUserId, periodType, year, month, includeFarmers = false, repository = mccRepository }) {
    const { startDate } = getPeriodDates(year, month, periodType);
    const existing = typeof repository.getAccountingPeriod === 'function'
      ? await repository.getAccountingPeriod(Number(ownerUserId), {
          periodType,
          year: Number(year),
          month: Number(month),
          startDate,
        })
      : null;

    if (existing && existing.status !== 'Draft' && existing.snapshotData) {
      // Historical frozen data preserved!
      const payroll = await repository.listPayrollRecords(Number(ownerUserId), existing.id);
      return {
        ...existing.snapshotData,
        id: existing.id,
        status: existing.status,
        approvedAt: existing.approvedAt,
        totalPaid: existing.totalPaid,
        outstandingBalance: round2(existing.totalNet - existing.totalPaid),
        payrollRecords: payroll,
        isFrozen: true,
      };
    }

    // Live calculation for Draft
    const live = await this.calculatePeriodData({ ownerUserId, periodType, year, month, includeFarmers, repository });
    if (existing) {
      const payroll = await repository.listPayrollRecords(Number(ownerUserId), existing.id);
      return {
        ...live,
        id: existing.id,
        status: existing.status,
        approvedAt: existing.approvedAt,
        totalPaid: existing.totalPaid,
        outstandingBalance: round2(live.totalNet - existing.totalPaid),
        payrollRecords: payroll,
        isFrozen: false,
      };
    }
    return { ...live, id: null, status: 'Draft', payrollRecords: [], isFrozen: false };
  },

  async approvePeriod({ ownerUserId, actorId, periodType, year, month, notes = '', repository = mccRepository }) {
    const settings = await repository.getSettings(Number(ownerUserId));
    if (settings?.accountingMode === 'MODE_B' || settings?.farmerAccountingEnabled) {
      throw Object.assign(
        new Error('Mode B finalization requires a complete farmer register and both Collector and Manager confirmations. This backend workflow is not implemented yet.'),
        { statusCode: 409, code: 'MCC_MODE_B_DUAL_APPROVAL_REQUIRED' }
      );
    }

    const calculated = await this.calculatePeriodData({ ownerUserId, periodType, year, month, repository });
    const { startDate, endDate } = getPeriodDates(year, month, periodType);

    // Freeze snapshot data
    const snapshot = {
      ...calculated,
      approvedAt: new Date().toISOString(),
    };

    const period = await repository.upsertAccountingPeriod(Number(ownerUserId), {
      periodType,
      year: Number(year),
      month: Number(month),
      startDate,
      endDate,
      status: 'Approved',
      approvedBy: Number(actorId),
      approvedAt: new Date().toISOString(),
      snapshotData: snapshot,
      totalVolume: calculated.totalVolume,
      totalGross: calculated.totalGross,
      totalDeductions: calculated.totalDeductions,
      totalNet: calculated.totalNet,
      totalPaid: 0,
      notes,
    });

    // Populate individual collector payroll records
    for (const c of calculated.collectors) {
      await repository.upsertPayrollRecord(Number(ownerUserId), period.id, {
        mccCollectorId: c.collectorId,
        morningLiters: c.morningLiters,
        eveningLiters: c.eveningLiters,
        totalLiters: c.totalLiters,
        pricePerLiter: c.pricePerLiter,
        additionalRate: c.additionalRate,
        grossAmount: c.grossAmount,
        deductionsAmount: c.deductionsAmount,
        paymentStatus: 'Approved',
      });
    }

    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'ACCOUNTING_PERIOD',
      entityId: period.id,
      action: 'APPROVED',
      newData: snapshot,
    });

    const payroll = await repository.listPayrollRecords(Number(ownerUserId), period.id);
    return {
      ...period,
      snapshotData: snapshot,
      payrollRecords: payroll,
    };
  },

  async recordPayrollPayment({ ownerUserId, actorId, payrollId, input, repository = mccRepository }) {
    if (!input.amountPaid || Number(input.amountPaid) <= 0) throw badRequest('Amafaranga yishyuwe agomba kurenga zero (amountPaid must be > 0).');
    const payment = await repository.recordPayrollPayment(Number(ownerUserId), Number(payrollId), input);
    if (!payment) throw notFound('Payroll statement not found.');

    await repository.recordAudit(Number(ownerUserId), Number(actorId), {
      entityType: 'PAYROLL_RECORD',
      entityId: payrollId,
      action: 'PAID',
      newData: payment,
    });
    return payment;
  },

  // Monthly Consolidation (combines period 1 and period 2)
  async getMonthlyConsolidation({ ownerUserId, year, month, includeFarmers = false, repository = mccRepository }) {
    const p1 = await this.getPeriodSummary({ ownerUserId, periodType: 'first-half', year, month, includeFarmers, repository });
    const p2 = await this.getPeriodSummary({ ownerUserId, periodType: 'second-half', year, month, includeFarmers, repository });
    const settings = await repository.getSettings(Number(ownerUserId));
    const collectors = await repository.listCollectors(Number(ownerUserId));

    const totalVolume = round2(p1.totalVolume + p2.totalVolume);
    const totalGross = round2(p1.totalGross + p2.totalGross);
    const totalEjoheza = round2((p1.totalEjoheza || 0) + (p2.totalEjoheza || 0));
    const totalOtherDeductions = round2((p1.totalOtherDeductions || 0) + (p2.totalOtherDeductions || 0));
    const totalDeductions = round2(p1.totalDeductions + p2.totalDeductions);
    const totalNet = round2(p1.totalNet + p2.totalNet);
    const totalPaid = round2((p1.totalPaid || 0) + (p2.totalPaid || 0));
    const outstandingBalance = round2(totalNet - totalPaid);

    // Optional Farmer monthly distribution
    let monthlyFarmers = [];
    if (settings.farmerAccountingEnabled || settings.accountingMode === 'MODE_B' || includeFarmers) {
      const farmers = (await repository.listFarmers(Number(ownerUserId), { limit: 10000 })).data;
      monthlyFarmers = farmers.map((f) => {
        const fp1 = (p1.farmers || []).find((x) => Number(x.farmerId) === Number(f.id)) || {
          totalLiters: 0, grossAmount: 0, ejohezaAmount: 0, otherDeductionsAmount: 0, deductionsAmount: 0, netAmount: 0,
        };
        const fp2 = (p2.farmers || []).find((x) => Number(x.farmerId) === Number(f.id)) || {
          totalLiters: 0, grossAmount: 0, ejohezaAmount: 0, otherDeductionsAmount: 0, deductionsAmount: 0, netAmount: 0,
        };

        const period1Liters = fp1.totalLiters;
        const period2Liters = fp2.totalLiters;
        const totalLiters = round2(fp1.totalLiters + fp2.totalLiters);
        const grossAmount = round2(fp1.grossAmount + fp2.grossAmount);

        const period1Ejoheza = fp1.ejohezaAmount !== undefined ? fp1.ejohezaAmount : round2(fp1.totalLiters * 50);
        const period2Ejoheza = fp2.ejohezaAmount !== undefined ? fp2.ejohezaAmount : round2(fp2.totalLiters * 50);
        const ejohezaAmount = round2(period1Ejoheza + period2Ejoheza);

        const otherDeductionsAmount = round2((fp1.otherDeductionsAmount || 0) + (fp2.otherDeductionsAmount || 0));
        const deductionsAmount = round2(fp1.deductionsAmount + fp2.deductionsAmount);
        const net = round2(fp1.netAmount + fp2.netAmount);

        return {
          farmerId: f.id,
          farmerCode: f.farmerCode,
          farmerName: f.name,
          nationalId: f.nationalId,
          phone: f.phone,
          bankName: f.bankName,
          accountNumber: f.accountNumber,
          collectorId: f.mccCollectorId,
          collectorName: f.collectorName,
          period1Liters,
          period2Liters,
          totalLiters,
          pricePerLiter: Number(settings.baseMilkPrice || 400),
          grossAmount,
          ejohezaRate: 50,
          period1Ejoheza,
          period2Ejoheza,
          ejohezaAmount,
          otherDeductionsAmount,
          deductionsAmount,
          netAmount: net,
          amountPaid: 0,
          outstandingAmount: net,
        };
      });
    }

    // Merge collector monthly payroll
    const monthlyCollectors = collectors.map((c) => {
      const colP1 = p1.collectors.find((x) => Number(x.collectorId) === Number(c.id)) || {
        morningLiters: 0, eveningLiters: 0, totalLiters: 0, grossAmount: 0, ejohezaAmount: 0, otherDeductionsAmount: 0, deductionsAmount: 0, netAmount: 0,
      };
      const colP2 = p2.collectors.find((x) => Number(x.collectorId) === Number(c.id)) || {
        morningLiters: 0, eveningLiters: 0, totalLiters: 0, grossAmount: 0, ejohezaAmount: 0, otherDeductionsAmount: 0, deductionsAmount: 0, netAmount: 0,
      };

      const prP1 = (p1.payrollRecords || []).find((pr) => Number(pr.mccCollectorId) === Number(c.id));
      const prP2 = (p2.payrollRecords || []).find((pr) => Number(pr.mccCollectorId) === Number(c.id));
      const paidP1 = Number(prP1?.amountPaid || 0);
      const paidP2 = Number(prP2?.amountPaid || 0);

      const period1Liters = colP1.totalLiters;
      const period2Liters = colP2.totalLiters;
      const totalLiters = round2(colP1.totalLiters + colP2.totalLiters);
      const grossAmount = round2(colP1.grossAmount + colP2.grossAmount);

      const period1Ejoheza = colP1.ejohezaAmount !== undefined ? colP1.ejohezaAmount : round2(colP1.totalLiters * 50);
      const period2Ejoheza = colP2.ejohezaAmount !== undefined ? colP2.ejohezaAmount : round2(colP2.totalLiters * 50);
      const ejohezaAmount = round2(period1Ejoheza + period2Ejoheza);

      const otherDeductionsAmount = round2((colP1.otherDeductionsAmount || 0) + (colP2.otherDeductionsAmount || 0));
      const deductionsAmount = round2(colP1.deductionsAmount + colP2.deductionsAmount);
      const net = round2(colP1.netAmount + colP2.netAmount);
      const paid = round2(paidP1 + paidP2);
      const remaining = round2(net - paid);
      const assignedFarmersCount = monthlyFarmers.filter((f) => Number(f.collectorId) === Number(c.id)).length;

      return {
        collectorId: c.id,
        collectorCode: c.collectorCode,
        collectorName: c.name,
        nationalId: c.nationalId,
        phone: c.phone,
        bankName: c.bankName,
        accountNumber: c.accountNumber,
        period1Liters,
        period2Liters,
        totalLiters,
        pricePerLiter: c.customPricePerLiter || settings.baseMilkPrice || 400,
        additionalRate: c.customAdditionalRate || settings.additionalRate || 0,
        grossAmount,
        ejohezaRate: 50,
        period1Ejoheza,
        period2Ejoheza,
        ejohezaAmount,
        otherDeductionsAmount,
        deductionsAmount,
        netAmount: net,
        amountPaid: paid,
        remainingBalance: remaining,
        paymentStatus: remaining <= 0 ? 'Paid' : paid > 0 ? 'Partially paid' : 'Approved',
        assignedFarmersCount,
      };
    });

    const totalFarmerVolume = round2(monthlyFarmers.reduce((sum, f) => sum + f.totalLiters, 0));
    const totalFarmerGross = round2(monthlyFarmers.reduce((sum, f) => sum + f.grossAmount, 0));
    const totalFarmerEjoheza = round2(monthlyFarmers.reduce((sum, f) => sum + f.ejohezaAmount, 0));
    const totalFarmerOtherDeductions = round2(monthlyFarmers.reduce((sum, f) => sum + f.otherDeductionsAmount, 0));
    const totalFarmerDeductions = round2(monthlyFarmers.reduce((sum, f) => sum + f.deductionsAmount, 0));
    const totalFarmerNet = round2(monthlyFarmers.reduce((sum, f) => sum + f.netAmount, 0));

    return {
      periodType: 'monthly',
      year: Number(year),
      month: Number(month),
      startDate: p1.startDate,
      endDate: p2.endDate,
      settings,
      period1: p1,
      period2: p2,
      totalVolume,
      totalGross,
      totalEjoheza,
      totalOtherDeductions,
      totalDeductions,
      totalNet,
      totalFarmerVolume,
      totalFarmerGross,
      totalFarmerEjoheza,
      totalFarmerOtherDeductions,
      totalFarmerDeductions,
      totalFarmerNet,
      totalPaid,
      outstandingBalance,
      collectors: monthlyCollectors,
      farmers: monthlyFarmers,
    };
  },

  async getIndividualCollectorUkweziReport({ ownerUserId, collectorId, periodType = 'first-half', year, month, repository = mccRepository }) {
    if (!collectorId) throw badRequest('collectorId is required.');
    const collector = await repository.getCollectorById(Number(ownerUserId), Number(collectorId));
    if (!collector) throw notFound('Collector not found.');

    let periodSummary;
    if (periodType === 'monthly') {
      periodSummary = await this.getMonthlyConsolidation({ ownerUserId, year, month, includeFarmers: true, repository });
    } else {
      periodSummary = await this.getPeriodSummary({ ownerUserId, periodType, year, month, includeFarmers: true, repository });
    }

    const colData = periodSummary.collectors.find((c) => Number(c.collectorId) === Number(collectorId)) || {
      collectorId: collector.id,
      collectorCode: collector.collectorCode,
      collectorName: collector.name,
      nationalId: collector.nationalId,
      phone: collector.phone,
      bankName: collector.bankName,
      accountNumber: collector.accountNumber,
      morningLiters: 0,
      eveningLiters: 0,
      totalLiters: 0,
      pricePerLiter: collector.customPricePerLiter || periodSummary.settings?.baseMilkPrice || 400,
      additionalRate: collector.customAdditionalRate || periodSummary.settings?.additionalRate || 0,
      grossAmount: 0,
      ejohezaRate: 50,
      ejohezaAmount: 0,
      otherDeductionsAmount: 0,
      deductionsAmount: 0,
      netAmount: 0,
      amountPaid: 0,
      remainingBalance: 0,
      paymentStatus: 'Draft',
      deliveryDaysCount: 0,
      assignedFarmersCount: 0,
    };

    const farmers = (periodSummary.farmers || []).filter((f) => Number(f.collectorId) === Number(collectorId));
    const milkEntries = await repository.listDailyMilk(Number(ownerUserId), {
      startDate: periodSummary.startDate || periodSummary.period1?.startDate,
      endDate: periodSummary.endDate || periodSummary.period2?.endDate,
      collectorId: Number(collectorId),
    });

    const totalFarmerVolume = round2(farmers.reduce((s, f) => s + Number(f.totalLiters || 0), 0));
    const totalFarmerGross = round2(farmers.reduce((s, f) => s + Number(f.grossAmount || 0), 0));
    const totalFarmerEjoheza = round2(farmers.reduce((s, f) => s + Number(f.ejohezaAmount || 0), 0));
    const totalFarmerOtherDeductions = round2(farmers.reduce((s, f) => s + Number(f.otherDeductionsAmount || 0), 0));
    const totalFarmerDeductions = round2(farmers.reduce((s, f) => s + Number(f.deductionsAmount || 0), 0));
    const totalFarmerNet = round2(farmers.reduce((s, f) => s + Number(f.netAmount || 0), 0));

    return {
      org: periodSummary.settings,
      period: periodSummary,
      collector: colData,
      farmers,
      farmerTotals: {
        totalVolume: totalFarmerVolume,
        totalGross: totalFarmerGross,
        totalEjoheza: totalFarmerEjoheza,
        totalOtherDeductions: totalFarmerOtherDeductions,
        totalDeductions: totalFarmerDeductions,
        totalNet: totalFarmerNet,
        farmersCount: farmers.length,
      },
      milkEntries,
    };
  },

  // Audit
  async listAuditLogs({ ownerUserId, limit = 50, repository = mccRepository }) {
    return repository.listAuditLogs(Number(ownerUserId), { limit: Math.min(Number(limit) || 50, 100) });
  },
};

mccService.getPeriodDates = getPeriodDates;
mccService.round2 = round2;

module.exports = mccService;
