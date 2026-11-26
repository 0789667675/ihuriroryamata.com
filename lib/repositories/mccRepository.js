const { query, getPool } = require('../postgres.js');

const defaultCategories = ['Veti', 'Ibyatsi/Feed', 'Advance', 'Umugabane', 'Mituelle', 'Other'];

const mccRepository = {
  // Settings
  async getSettings(ownerUserId) {
    const res = await query(
      `SELECT id, owner_user_id AS "ownerUserId", accounting_mode AS "accountingMode",
              farmer_accounting_enabled AS "farmerAccountingEnabled",
              org_name AS "orgName", org_code AS "orgCode", district, sector,
              phone, email, bank_name AS "bankName", bank_account AS "bankAccount",
              manager_name AS "managerName",
              base_milk_price::numeric AS "baseMilkPrice",
              additional_rate::numeric AS "additionalRate",
              transport_rate::numeric AS "transportRate",
              deduction_categories AS "deductionCategories",
              created_at AS "createdAt", updated_at AS "updatedAt"
       FROM public.mcc_organization_settings
       WHERE owner_user_id = $1`,
      [ownerUserId]
    );
    if (res.rows.length > 0) return res.rows[0];

    // Return default settings if none saved yet
    const userRes = await query(`SELECT name, email, phone FROM public.users WHERE id = $1`, [ownerUserId]);
    const u = userRes.rows[0] || {};
    return {
      id: null,
      ownerUserId,
      accountingMode: 'MODE_A',
      farmerAccountingEnabled: false,
      orgName: u.name || "IHURIRO RY'AMATA MCC",
      orgCode: 'MCC-001',
      district: '',
      sector: '',
      phone: u.phone || '',
      email: u.email || '',
      bankName: 'BK',
      bankAccount: '',
      managerName: u.name || '',
      baseMilkPrice: 400.00,
      additionalRate: 0.00,
      transportRate: 0.00,
      deductionCategories: defaultCategories,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  },

  async upsertSettings(ownerUserId, data) {
    const res = await query(
      `INSERT INTO public.mcc_organization_settings (
         owner_user_id, accounting_mode, farmer_accounting_enabled,
         org_name, org_code, district, sector, phone, email,
         bank_name, bank_account, manager_name,
         base_milk_price, additional_rate, transport_rate,
         deduction_categories, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
       ON CONFLICT (owner_user_id) DO UPDATE SET
         accounting_mode = EXCLUDED.accounting_mode,
         farmer_accounting_enabled = EXCLUDED.farmer_accounting_enabled,
         org_name = EXCLUDED.org_name,
         org_code = EXCLUDED.org_code,
         district = EXCLUDED.district,
         sector = EXCLUDED.sector,
         phone = EXCLUDED.phone,
         email = EXCLUDED.email,
         bank_name = EXCLUDED.bank_name,
         bank_account = EXCLUDED.bank_account,
         manager_name = EXCLUDED.manager_name,
         base_milk_price = EXCLUDED.base_milk_price,
         additional_rate = EXCLUDED.additional_rate,
         transport_rate = EXCLUDED.transport_rate,
         deduction_categories = EXCLUDED.deduction_categories,
         updated_at = NOW()
       RETURNING id, owner_user_id AS "ownerUserId", accounting_mode AS "accountingMode",
                 farmer_accounting_enabled AS "farmerAccountingEnabled",
                 org_name AS "orgName", org_code AS "orgCode", district, sector,
                 phone, email, bank_name AS "bankName", bank_account AS "bankAccount",
                 manager_name AS "managerName",
                 base_milk_price::numeric AS "baseMilkPrice",
                 additional_rate::numeric AS "additionalRate",
                 transport_rate::numeric AS "transportRate",
                 deduction_categories AS "deductionCategories",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        data.accountingMode || 'MODE_A',
        Boolean(data.farmerAccountingEnabled),
        data.orgName || '',
        data.orgCode || '',
        data.district || '',
        data.sector || '',
        data.phone || '',
        data.email || '',
        data.bankName || '',
        data.bankAccount || '',
        data.managerName || '',
        Number(data.baseMilkPrice || 400),
        Number(data.additionalRate || 0),
        Number(data.transportRate || 0),
        JSON.stringify(data.deductionCategories || defaultCategories),
      ]
    );
    return res.rows[0];
  },

  // Collectors
  async listCollectors(ownerUserId, { search = '', status = '' } = {}) {
    let sql = `
      SELECT c.id, c.owner_user_id AS "ownerUserId", c.collector_code AS "collectorCode",
             c.name, c.national_id AS "nationalId", c.phone,
             c.bank_name AS "bankName", c.account_number AS "accountNumber",
             c.location, c.custom_price_per_liter::numeric AS "customPricePerLiter",
             c.custom_additional_rate::numeric AS "customAdditionalRate",
             c.status, c.created_at AS "createdAt", c.updated_at AS "updatedAt",
             (SELECT COUNT(*)::int FROM public.mcc_farmers f WHERE f.mcc_collector_id = c.id) AS "farmerCount",
             COALESCE((SELECT SUM(m.total_liters)::numeric FROM public.mcc_daily_milk_records m WHERE m.mcc_collector_id = c.id AND m.status = 'valid'), 0) AS "totalLiters"
      FROM public.mcc_collectors c
      WHERE c.owner_user_id = $1
    `;
    const params = [ownerUserId];
    if (search) {
      params.push(`%${search.trim().toLowerCase()}%`);
      sql += ` AND (LOWER(c.name) LIKE $${params.length} OR LOWER(c.collector_code) LIKE $${params.length} OR LOWER(c.phone) LIKE $${params.length})`;
    }
    if (status && status !== 'all') {
      params.push(status);
      sql += ` AND c.status = $${params.length}`;
    }
    sql += ` ORDER BY c.collector_code ASC, c.name ASC`;
    const res = await query(sql, params);
    return res.rows;
  },

  async getCollectorById(ownerUserId, id) {
    const res = await query(
      `SELECT c.id, c.owner_user_id AS "ownerUserId", c.collector_code AS "collectorCode",
              c.name, c.national_id AS "nationalId", c.phone,
              c.bank_name AS "bankName", c.account_number AS "accountNumber",
              c.location, c.custom_price_per_liter::numeric AS "customPricePerLiter",
              c.custom_additional_rate::numeric AS "customAdditionalRate",
              c.status, c.created_at AS "createdAt", c.updated_at AS "updatedAt",
              (SELECT COUNT(*)::int FROM public.mcc_farmers f WHERE f.mcc_collector_id = c.id) AS "farmerCount",
              COALESCE((SELECT SUM(m.total_liters)::numeric FROM public.mcc_daily_milk_records m WHERE m.mcc_collector_id = c.id AND m.status = 'valid'), 0) AS "totalLiters"
       FROM public.mcc_collectors c
       WHERE c.owner_user_id = $1 AND c.id = $2`,
      [ownerUserId, id]
    );
    return res.rows[0] || null;
  },

  async createCollector(ownerUserId, data) {
    const res = await query(
      `INSERT INTO public.mcc_collectors (
         owner_user_id, collector_code, name, national_id, phone,
         bank_name, account_number, location,
         custom_price_per_liter, custom_additional_rate, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, owner_user_id AS "ownerUserId", collector_code AS "collectorCode",
                 name, national_id AS "nationalId", phone,
                 bank_name AS "bankName", account_number AS "accountNumber",
                 location, custom_price_per_liter::numeric AS "customPricePerLiter",
                 custom_additional_rate::numeric AS "customAdditionalRate",
                 status, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        data.collectorCode,
        data.name,
        data.nationalId || null,
        data.phone || null,
        data.bankName || null,
        data.accountNumber || null,
        data.location || null,
        data.customPricePerLiter !== undefined && data.customPricePerLiter !== null && data.customPricePerLiter !== '' ? Number(data.customPricePerLiter) : null,
        data.customAdditionalRate !== undefined && data.customAdditionalRate !== null && data.customAdditionalRate !== '' ? Number(data.customAdditionalRate) : null,
        data.status || 'active',
      ]
    );
    return res.rows[0];
  },

  async updateCollector(ownerUserId, id, data) {
    const res = await query(
      `UPDATE public.mcc_collectors SET
         name = COALESCE($3, name),
         collector_code = COALESCE($4, collector_code),
         national_id = COALESCE($5, national_id),
         phone = COALESCE($6, phone),
         bank_name = COALESCE($7, bank_name),
         account_number = COALESCE($8, account_number),
         location = COALESCE($9, location),
         custom_price_per_liter = $10,
         custom_additional_rate = $11,
         status = COALESCE($12, status),
         updated_at = NOW()
       WHERE owner_user_id = $1 AND id = $2
       RETURNING id, owner_user_id AS "ownerUserId", collector_code AS "collectorCode",
                 name, national_id AS "nationalId", phone,
                 bank_name AS "bankName", account_number AS "accountNumber",
                 location, custom_price_per_liter::numeric AS "customPricePerLiter",
                 custom_additional_rate::numeric AS "customAdditionalRate",
                 status, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        id,
        data.name,
        data.collectorCode,
        data.nationalId,
        data.phone,
        data.bankName,
        data.accountNumber,
        data.location,
        data.customPricePerLiter !== undefined ? (data.customPricePerLiter === null || data.customPricePerLiter === '' ? null : Number(data.customPricePerLiter)) : null,
        data.customAdditionalRate !== undefined ? (data.customAdditionalRate === null || data.customAdditionalRate === '' ? null : Number(data.customAdditionalRate)) : null,
        data.status,
      ]
    );
    return res.rows[0] || null;
  },

  async createCollectorsBulk(ownerUserId, collectorsArray = []) {
    const created = [];
    const skipped = [];
    for (const c of collectorsArray) {
      try {
        const row = await this.createCollector(ownerUserId, c);
        if (row) created.push(row);
      } catch (err) {
        skipped.push({ collector: c, error: err.message });
      }
    }
    return { created, skipped, count: created.length };
  },

  // Farmers (Optional - Mode B)
  async listFarmers(ownerUserId, { collectorId = null, search = '', limit = 50, offset = 0 } = {}) {
    let sql = `
      SELECT f.id, f.owner_user_id AS "ownerUserId", f.mcc_collector_id AS "mccCollectorId",
             f.farmer_code AS "farmerCode", f.name, f.national_id AS "nationalId",
             f.phone, f.bank_name AS "bankName", f.account_number AS "accountNumber",
             f.status, f.created_at AS "createdAt", f.updated_at AS "updatedAt",
             c.name AS "collectorName", c.collector_code AS "collectorCode",
             COALESCE((SELECT SUM(m.total_liters)::numeric FROM public.mcc_daily_milk_records m WHERE m.mcc_farmer_id = f.id AND m.status = 'valid'), 0) AS "totalLiters"
      FROM public.mcc_farmers f
      JOIN public.mcc_collectors c ON c.id = f.mcc_collector_id
      WHERE f.owner_user_id = $1
    `;
    const params = [ownerUserId];
    if (collectorId) {
      params.push(collectorId);
      sql += ` AND f.mcc_collector_id = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim().toLowerCase()}%`);
      sql += ` AND (LOWER(f.name) LIKE $${params.length} OR LOWER(f.phone) LIKE $${params.length} OR LOWER(f.farmer_code) LIKE $${params.length} OR LOWER(c.name) LIKE $${params.length})`;
    }
    sql += ` ORDER BY c.name ASC, f.name ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);
    const res = await query(sql, params);

    // Total count for pagination
    let countSql = `
      SELECT COUNT(*)::int AS count
      FROM public.mcc_farmers f
      JOIN public.mcc_collectors c ON c.id = f.mcc_collector_id
      WHERE f.owner_user_id = $1
    `;
    const countParams = [ownerUserId];
    if (collectorId) {
      countParams.push(collectorId);
      countSql += ` AND f.mcc_collector_id = $${countParams.length}`;
    }
    if (search) {
      countParams.push(`%${search.trim().toLowerCase()}%`);
      countSql += ` AND (LOWER(f.name) LIKE $${countParams.length} OR LOWER(f.phone) LIKE $${countParams.length} OR LOWER(f.farmer_code) LIKE $${countParams.length} OR LOWER(c.name) LIKE $${countParams.length})`;
    }
    const countRes = await query(countSql, countParams);
    return {
      data: res.rows,
      total: countRes.rows[0]?.count || 0,
      limit,
      offset,
    };
  },

  async createFarmer(ownerUserId, data) {
    const res = await query(
      `INSERT INTO public.mcc_farmers (
         owner_user_id, mcc_collector_id, farmer_code, name,
         national_id, phone, bank_name, account_number, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, owner_user_id AS "ownerUserId", mcc_collector_id AS "mccCollectorId",
                 farmer_code AS "farmerCode", name, national_id AS "nationalId",
                 phone, bank_name AS "bankName", account_number AS "accountNumber",
                 status, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        data.mccCollectorId,
        data.farmerCode || null,
        data.name,
        data.nationalId || null,
        data.phone || null,
        data.bankName || null,
        data.accountNumber || null,
        data.status || 'active',
      ]
    );
    return res.rows[0];
  },

  async updateFarmer(ownerUserId, id, data) {
    const res = await query(
      `UPDATE public.mcc_farmers SET
         name = COALESCE($3, name),
         mcc_collector_id = COALESCE($4, mcc_collector_id),
         farmer_code = COALESCE($5, farmer_code),
         national_id = COALESCE($6, national_id),
         phone = COALESCE($7, phone),
         bank_name = COALESCE($8, bank_name),
         account_number = COALESCE($9, account_number),
         status = COALESCE($10, status),
         updated_at = NOW()
       WHERE owner_user_id = $1 AND id = $2
       RETURNING id, owner_user_id AS "ownerUserId", mcc_collector_id AS "mccCollectorId",
                 farmer_code AS "farmerCode", name, national_id AS "nationalId",
                 phone, bank_name AS "bankName", account_number AS "accountNumber",
                 status, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        id,
        data.name,
        data.mccCollectorId,
        data.farmerCode,
        data.nationalId,
        data.phone,
        data.bankName,
        data.accountNumber,
        data.status,
      ]
    );
    return res.rows[0] || null;
  },

  async createFarmersBulk(ownerUserId, farmersArray = []) {
    const created = [];
    const skipped = [];
    for (const f of farmersArray) {
      try {
        const row = await this.createFarmer(ownerUserId, f);
        if (row) created.push(row);
      } catch (err) {
        skipped.push({ farmer: f, error: err.message });
      }
    }
    return { created, skipped, count: created.length };
  },

  // Daily Milk
  async listDailyMilk(ownerUserId, { date = null, startDate = null, endDate = null, collectorId = null, farmerId = null } = {}) {
    let sql = `
      SELECT m.id, m.owner_user_id AS "ownerUserId", m.mcc_collector_id AS "mccCollectorId",
             m.mcc_farmer_id AS "mccFarmerId", m.record_date::text AS "recordDate",
             m.morning_liters::numeric AS "morningLiters",
             m.evening_liters::numeric AS "eveningLiters",
             m.total_liters::numeric AS "totalLiters",
             m.price_per_liter::numeric AS "pricePerLiter",
             m.additional_rate::numeric AS "additionalRate",
             m.gross_amount::numeric AS "grossAmount",
             m.deductions_amount::numeric AS "deductionsAmount",
             m.adjustments_amount::numeric AS "adjustmentsAmount",
             m.net_amount::numeric AS "netAmount",
             m.status, m.notes, m.created_at AS "createdAt", m.updated_at AS "updatedAt",
             c.name AS "collectorName", c.collector_code AS "collectorCode",
             f.name AS "farmerName", f.farmer_code AS "farmerCode",
             f.national_id AS "farmerNationalId", f.phone AS "farmerPhone",
             f.bank_name AS "farmerBankName", f.account_number AS "farmerAccountNumber"
      FROM public.mcc_daily_milk_records m
      JOIN public.mcc_collectors c ON c.id = m.mcc_collector_id
      LEFT JOIN public.mcc_farmers f ON f.id = m.mcc_farmer_id
      WHERE m.owner_user_id = $1
    `;
    const params = [ownerUserId];
    if (date) {
      params.push(date);
      sql += ` AND m.record_date = $${params.length}`;
    } else {
      if (startDate) {
        params.push(startDate);
        sql += ` AND m.record_date >= $${params.length}`;
      }
      if (endDate) {
        params.push(endDate);
        sql += ` AND m.record_date <= $${params.length}`;
      }
    }
    if (collectorId) {
      params.push(collectorId);
      sql += ` AND m.mcc_collector_id = $${params.length}`;
    }
    if (farmerId) {
      params.push(farmerId);
      sql += ` AND m.mcc_farmer_id = $${params.length}`;
    }
    sql += ` ORDER BY m.record_date DESC, c.name ASC, m.id ASC`;
    const res = await query(sql, params);
    return res.rows;
  },

  async recordDailyMilk(ownerUserId, data) {
    const morning = Number(data.morningLiters || 0);
    const evening = Number(data.eveningLiters || 0);
    const total = Number((morning + evening).toFixed(2));
    const price = Number(data.pricePerLiter || 0);
    const addRate = Number(data.additionalRate || 0);
    const gross = Number((total * (price + addRate)).toFixed(2));
    const deductions = Number(data.deductionsAmount || 0);
    const adjustments = Number(data.adjustmentsAmount || 0);
    const net = Number((gross - deductions + adjustments).toFixed(2));

    const res = await query(
      `INSERT INTO public.mcc_daily_milk_records (
         owner_user_id, mcc_collector_id, mcc_farmer_id,
         record_date, morning_liters, evening_liters, total_liters,
         price_per_liter, additional_rate, gross_amount,
         deductions_amount, adjustments_amount, net_amount,
         status, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id, owner_user_id AS "ownerUserId", mcc_collector_id AS "mccCollectorId",
                 mcc_farmer_id AS "mccFarmerId", record_date::text AS "recordDate",
                 morning_liters::numeric AS "morningLiters",
                 evening_liters::numeric AS "eveningLiters",
                 total_liters::numeric AS "totalLiters",
                 price_per_liter::numeric AS "pricePerLiter",
                 additional_rate::numeric AS "additionalRate",
                 gross_amount::numeric AS "grossAmount",
                 deductions_amount::numeric AS "deductionsAmount",
                 adjustments_amount::numeric AS "adjustmentsAmount",
                 net_amount::numeric AS "netAmount",
                 status, notes, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        data.mccCollectorId,
        data.mccFarmerId || null,
        data.recordDate,
        morning,
        evening,
        total,
        price,
        addRate,
        gross,
        deductions,
        adjustments,
        net,
        data.status || 'valid',
        data.notes || null,
      ]
    );
    return res.rows[0];
  },

  async updateDailyMilk(ownerUserId, id, data) {
    const morning = Number(data.morningLiters || 0);
    const evening = Number(data.eveningLiters || 0);
    const total = Number((morning + evening).toFixed(2));
    const price = Number(data.pricePerLiter || 0);
    const addRate = Number(data.additionalRate || 0);
    const gross = Number((total * (price + addRate)).toFixed(2));
    const deductions = Number(data.deductionsAmount || 0);
    const adjustments = Number(data.adjustmentsAmount || 0);
    const net = Number((gross - deductions + adjustments).toFixed(2));

    const res = await query(
      `UPDATE public.mcc_daily_milk_records SET
         morning_liters = $3,
         evening_liters = $4,
         total_liters = $5,
         price_per_liter = $6,
         additional_rate = $7,
         gross_amount = $8,
         deductions_amount = $9,
         adjustments_amount = $10,
         net_amount = $11,
         status = COALESCE($12, status),
         notes = COALESCE($13, notes),
         updated_at = NOW()
       WHERE owner_user_id = $1 AND id = $2
       RETURNING id, owner_user_id AS "ownerUserId", mcc_collector_id AS "mccCollectorId",
                 mcc_farmer_id AS "mccFarmerId", record_date::text AS "recordDate",
                 morning_liters::numeric AS "morningLiters",
                 evening_liters::numeric AS "eveningLiters",
                 total_liters::numeric AS "totalLiters",
                 price_per_liter::numeric AS "pricePerLiter",
                 additional_rate::numeric AS "additionalRate",
                 gross_amount::numeric AS "grossAmount",
                 deductions_amount::numeric AS "deductionsAmount",
                 adjustments_amount::numeric AS "adjustmentsAmount",
                 net_amount::numeric AS "netAmount",
                 status, notes, created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        id,
        morning,
        evening,
        total,
        price,
        addRate,
        gross,
        deductions,
        adjustments,
        net,
        data.status,
        data.notes,
      ]
    );
    return res.rows[0] || null;
  },

  async voidDailyMilk(ownerUserId, id, reason) {
    const res = await query(
      `UPDATE public.mcc_daily_milk_records SET
         status = 'voided',
         notes = CONCAT(COALESCE(notes, ''), ' [Voided: ', $3::text, ']'),
         updated_at = NOW()
       WHERE owner_user_id = $1 AND id = $2
       RETURNING id, status, notes`,
      [ownerUserId, id, reason]
    );
    return res.rows[0] || null;
  },

  async batchRecordDailyMilk(ownerUserId, actorId, { recordDate, collectorId, records = [] }) {
    const saved = [];
    const updated = [];
    const runQuery = typeof this.query === 'function' ? this.query.bind(this) : query;

    // Fetch existing records for this collector and date to handle updates cleanly without duplicates
    const existingRes = await runQuery(
      `SELECT m.id, m.owner_user_id AS "ownerUserId", m.mcc_collector_id AS "mccCollectorId",
              m.mcc_farmer_id AS "mccFarmerId", m.record_date::text AS "recordDate",
              m.morning_liters::numeric AS "morningLiters",
              m.evening_liters::numeric AS "eveningLiters",
              m.total_liters::numeric AS "totalLiters",
              m.price_per_liter::numeric AS "pricePerLiter",
              m.additional_rate::numeric AS "additionalRate",
              m.status, m.notes
       FROM public.mcc_daily_milk_records m
       WHERE m.owner_user_id = $1 AND m.mcc_collector_id = $2 AND m.record_date = $3`,
      [ownerUserId, collectorId, recordDate]
    );

    const existingMap = new Map();
    existingRes.rows.forEach((r) => {
      const key = r.mccFarmerId ? String(r.mccFarmerId) : 'collector-only';
      existingMap.set(key, r);
    });

    for (const item of records) {
      const morning = Number(item.morningLiters || 0);
      const evening = Number(item.eveningLiters || 0);
      const total = Number((morning + evening).toFixed(2));
      const farmerKey = item.mccFarmerId ? String(item.mccFarmerId) : 'collector-only';

      const existingRecord = existingMap.get(farmerKey);

      if (existingRecord) {
        // Only update if numbers or notes actually changed
        const prevMorning = Number(existingRecord.morningLiters || 0);
        const prevEvening = Number(existingRecord.eveningLiters || 0);
        const changed = prevMorning !== morning || prevEvening !== evening || (item.notes && item.notes !== existingRecord.notes);

        if (changed) {
          const prevSnapshot = { ...existingRecord };
          const upd = await this.updateDailyMilk(ownerUserId, existingRecord.id, {
            morningLiters: morning,
            eveningLiters: evening,
            pricePerLiter: item.pricePerLiter !== undefined ? item.pricePerLiter : existingRecord.pricePerLiter,
            additionalRate: item.additionalRate !== undefined ? item.additionalRate : existingRecord.additionalRate,
            deductionsAmount: item.deductionsAmount !== undefined ? item.deductionsAmount : 0,
            adjustmentsAmount: 0,
            status: 'valid',
            notes: item.notes || existingRecord.notes || null,
          });

          await this.recordAudit(ownerUserId, actorId, {
            entityType: 'DAILY_MILK',
            entityId: existingRecord.id,
            action: 'CORRECTED',
            reason: item.reason || 'Batch spreadsheet correction',
            previousData: prevSnapshot,
            newData: upd,
          });
          updated.push(upd);
        } else {
          updated.push(existingRecord);
        }
      } else if (total > 0) {
        // Create new record
        const rec = await this.recordDailyMilk(ownerUserId, {
          mccCollectorId: collectorId,
          mccFarmerId: item.mccFarmerId || null,
          recordDate,
          morningLiters: morning,
          eveningLiters: evening,
          pricePerLiter: item.pricePerLiter,
          additionalRate: item.additionalRate,
          deductionsAmount: item.deductionsAmount || 0,
          status: 'valid',
          notes: item.notes || null,
        });

        await this.recordAudit(ownerUserId, actorId, {
          entityType: 'DAILY_MILK',
          entityId: rec.id,
          action: 'CREATED',
          reason: 'Batch spreadsheet intake',
          newData: rec,
        });
        saved.push(rec);
      }
    }

    return {
      recordDate,
      collectorId,
      createdCount: saved.length,
      updatedCount: updated.length,
      saved,
      updated,
      records: [...saved, ...updated],
    };
  },

  async getMilkAuditLogs(ownerUserId, milkId) {
    const res = await query(
      `SELECT a.id, a.owner_user_id AS "ownerUserId", a.actor_user_id AS "actorUserId",
              a.entity_type AS "entityType", a.entity_id AS "entityId",
              a.action, a.reason, a.previous_data AS "previousData", a.new_data AS "newData",
              a.created_at AS "createdAt",
              u.name AS "actorName", u.email AS "actorEmail"
       FROM public.mcc_audit_logs a
       LEFT JOIN public.users u ON u.id = a.actor_user_id
       WHERE a.owner_user_id = $1 AND a.entity_type = 'DAILY_MILK' AND a.entity_id = $2
       ORDER BY a.created_at DESC`,
      [ownerUserId, milkId]
    );
    return res.rows;
  },

  // Financial Records (Ibaruramari)
  async listFinancials(ownerUserId, { collectorId = null, farmerId = null, startDate = null, endDate = null, category = null } = {}) {
    let sql = `
      SELECT r.id, r.owner_user_id AS "ownerUserId", r.mcc_collector_id AS "mccCollectorId",
             r.mcc_farmer_id AS "mccFarmerId", r.record_date::text AS "recordDate",
             r.period_start::text AS "periodStart", r.period_end::text AS "periodEnd",
             r.category, r.amount::numeric AS "amount", r.notes,
             r.created_at AS "createdAt", r.updated_at AS "updatedAt",
             c.name AS "collectorName", c.collector_code AS "collectorCode",
             f.name AS "farmerName", f.farmer_code AS "farmerCode"
      FROM public.mcc_financial_records r
      JOIN public.mcc_collectors c ON c.id = r.mcc_collector_id
      LEFT JOIN public.mcc_farmers f ON f.id = r.mcc_farmer_id
      WHERE r.owner_user_id = $1
    `;
    const params = [ownerUserId];
    if (collectorId) {
      params.push(collectorId);
      sql += ` AND r.mcc_collector_id = $${params.length}`;
    }
    if (farmerId) {
      params.push(farmerId);
      sql += ` AND r.mcc_farmer_id = $${params.length}`;
    }
    if (startDate) {
      params.push(startDate);
      sql += ` AND r.record_date >= $${params.length}`;
    }
    if (endDate) {
      params.push(endDate);
      sql += ` AND r.record_date <= $${params.length}`;
    }
    if (category && category !== 'all') {
      params.push(category);
      sql += ` AND r.category = $${params.length}`;
    }
    sql += ` ORDER BY r.record_date DESC, r.id DESC`;
    const res = await query(sql, params);
    return res.rows;
  },

  async recordFinancial(ownerUserId, data) {
    const res = await query(
      `INSERT INTO public.mcc_financial_records (
         owner_user_id, mcc_collector_id, mcc_farmer_id,
         record_date, period_start, period_end, category, amount, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, owner_user_id AS "ownerUserId", mcc_collector_id AS "mccCollectorId",
                 mcc_farmer_id AS "mccFarmerId", record_date::text AS "recordDate",
                 period_start::text AS "periodStart", period_end::text AS "periodEnd",
                 category, amount::numeric AS "amount", notes,
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [
        ownerUserId,
        data.mccCollectorId,
        data.mccFarmerId || null,
        data.recordDate,
        data.periodStart,
        data.periodEnd,
        data.category,
        Number(data.amount || 0),
        data.notes || null,
      ]
    );
    return res.rows[0];
  },

  async deleteFinancial(ownerUserId, id) {
    const res = await query(
      `DELETE FROM public.mcc_financial_records WHERE owner_user_id = $1 AND id = $2 RETURNING id`,
      [ownerUserId, id]
    );
    return res.rows.length > 0;
  },

  // Accounting Periods & Payroll
  async getAccountingPeriod(ownerUserId, { periodType, year, month, startDate }) {
    const res = await query(
      `SELECT p.id, p.owner_user_id AS "ownerUserId", p.period_type AS "periodType",
              p.year, p.month, p.start_date::text AS "startDate", p.end_date::text AS "endDate",
              p.status, p.approved_by AS "approvedBy", p.approved_at AS "approvedAt",
              p.snapshot_data AS "snapshotData",
              p.total_volume::numeric AS "totalVolume",
              p.total_gross::numeric AS "totalGross",
              p.total_deductions::numeric AS "totalDeductions",
              p.total_net::numeric AS "totalNet",
              p.total_paid::numeric AS "totalPaid",
              p.notes, p.created_at AS "createdAt", p.updated_at AS "updatedAt"
       FROM public.mcc_accounting_periods p
       WHERE p.owner_user_id = $1 AND p.period_type = $2 AND p.year = $3 AND p.month = $4 AND p.start_date = $5`,
      [ownerUserId, periodType, year, month, startDate]
    );
    return res.rows[0] || null;
  },

  async listAccountingPeriods(ownerUserId, { year = null } = {}) {
    let sql = `
      SELECT p.id, p.owner_user_id AS "ownerUserId", p.period_type AS "periodType",
              p.year, p.month, p.start_date::text AS "startDate", p.end_date::text AS "endDate",
              p.status, p.approved_at AS "approvedAt",
              p.total_volume::numeric AS "totalVolume",
              p.total_gross::numeric AS "totalGross",
              p.total_deductions::numeric AS "totalDeductions",
              p.total_net::numeric AS "totalNet",
              p.total_paid::numeric AS "totalPaid",
              (p.total_net - p.total_paid)::numeric AS "outstandingBalance"
      FROM public.mcc_accounting_periods p
      WHERE p.owner_user_id = $1
    `;
    const params = [ownerUserId];
    if (year) {
      params.push(year);
      sql += ` AND p.year = $${params.length}`;
    }
    sql += ` ORDER BY p.year DESC, p.month DESC, p.start_date DESC`;
    const res = await query(sql, params);
    return res.rows;
  },

  async upsertAccountingPeriod(ownerUserId, data) {
    const res = await query(
      `INSERT INTO public.mcc_accounting_periods (
         owner_user_id, period_type, year, month, start_date, end_date,
         status, approved_by, approved_at, snapshot_data,
         total_volume, total_gross, total_deductions, total_net, total_paid, notes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       ON CONFLICT (owner_user_id, period_type, year, month, start_date) DO UPDATE SET
         status = EXCLUDED.status,
         approved_by = EXCLUDED.approved_by,
         approved_at = EXCLUDED.approved_at,
         snapshot_data = EXCLUDED.snapshot_data,
         total_volume = EXCLUDED.total_volume,
         total_gross = EXCLUDED.total_gross,
         total_deductions = EXCLUDED.total_deductions,
         total_net = EXCLUDED.total_net,
         total_paid = EXCLUDED.total_paid,
         notes = EXCLUDED.notes,
         updated_at = NOW()
       RETURNING id, owner_user_id AS "ownerUserId", period_type AS "periodType",
                 year, month, start_date::text AS "startDate", end_date::text AS "endDate",
                 status, approved_at AS "approvedAt", snapshot_data AS "snapshotData",
                 total_volume::numeric AS "totalVolume",
                 total_gross::numeric AS "totalGross",
                 total_deductions::numeric AS "totalDeductions",
                 total_net::numeric AS "totalNet",
                 total_paid::numeric AS "totalPaid"`,
      [
        ownerUserId,
        data.periodType,
        data.year,
        data.month,
        data.startDate,
        data.endDate,
        data.status || 'Draft',
        data.approvedBy || null,
        data.approvedAt || null,
        data.snapshotData ? JSON.stringify(data.snapshotData) : null,
        Number(data.totalVolume || 0),
        Number(data.totalGross || 0),
        Number(data.totalDeductions || 0),
        Number(data.totalNet || 0),
        Number(data.totalPaid || 0),
        data.notes || null,
      ]
    );
    return res.rows[0];
  },

  async listPayrollRecords(ownerUserId, periodId) {
    const res = await query(
      `SELECT pr.id, pr.owner_user_id AS "ownerUserId", pr.period_id AS "periodId",
              pr.mcc_collector_id AS "mccCollectorId",
              pr.morning_liters::numeric AS "morningLiters",
              pr.evening_liters::numeric AS "eveningLiters",
              pr.total_liters::numeric AS "totalLiters",
              pr.price_per_liter::numeric AS "pricePerLiter",
              pr.additional_rate::numeric AS "additionalRate",
              pr.gross_amount::numeric AS "grossAmount",
              pr.deductions_amount::numeric AS "deductionsAmount",
              pr.net_amount::numeric AS "netAmount",
              pr.amount_paid::numeric AS "amountPaid",
              pr.remaining_balance::numeric AS "remainingBalance",
              pr.payment_status AS "paymentStatus",
              pr.payment_method AS "paymentMethod",
              pr.payment_reference AS "paymentReference",
              pr.paid_at AS "paidAt",
              c.name AS "collectorName", c.collector_code AS "collectorCode",
              c.national_id AS "nationalId", c.phone,
              c.bank_name AS "bankName", c.account_number AS "accountNumber"
       FROM public.mcc_collector_payroll_records pr
       JOIN public.mcc_collectors c ON c.id = pr.mcc_collector_id
       WHERE pr.owner_user_id = $1 AND pr.period_id = $2
       ORDER BY c.collector_code ASC, c.name ASC`,
      [ownerUserId, periodId]
    );
    return res.rows;
  },

  async upsertPayrollRecord(ownerUserId, periodId, data) {
    const morning = Number(data.morningLiters || 0);
    const evening = Number(data.eveningLiters || 0);
    const total = Number((morning + evening).toFixed(2));
    const price = Number(data.pricePerLiter || 0);
    const addRate = Number(data.additionalRate || 0);
    const gross = Number((total * (price + addRate)).toFixed(2));
    const deductions = Number(data.deductionsAmount || 0);
    const net = Number((gross - deductions).toFixed(2));
    const paid = Number(data.amountPaid || 0);
    const balance = Number((net - paid).toFixed(2));

    const res = await query(
      `INSERT INTO public.mcc_collector_payroll_records (
         owner_user_id, period_id, mcc_collector_id,
         morning_liters, evening_liters, total_liters,
         price_per_liter, additional_rate, gross_amount,
         deductions_amount, net_amount, amount_paid, remaining_balance,
         payment_status, payment_method, payment_reference, paid_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       ON CONFLICT (period_id, mcc_collector_id) DO UPDATE SET
         morning_liters = EXCLUDED.morning_liters,
         evening_liters = EXCLUDED.evening_liters,
         total_liters = EXCLUDED.total_liters,
         price_per_liter = EXCLUDED.price_per_liter,
         additional_rate = EXCLUDED.additional_rate,
         gross_amount = EXCLUDED.gross_amount,
         deductions_amount = EXCLUDED.deductions_amount,
         net_amount = EXCLUDED.net_amount,
         amount_paid = EXCLUDED.amount_paid,
         remaining_balance = EXCLUDED.remaining_balance,
         payment_status = EXCLUDED.payment_status,
         payment_method = EXCLUDED.payment_method,
         payment_reference = EXCLUDED.payment_reference,
         paid_at = EXCLUDED.paid_at,
         updated_at = NOW()
       RETURNING id, owner_user_id AS "ownerUserId", period_id AS "periodId",
                 mcc_collector_id AS "mccCollectorId",
                 morning_liters::numeric AS "morningLiters",
                 evening_liters::numeric AS "eveningLiters",
                 total_liters::numeric AS "totalLiters",
                 price_per_liter::numeric AS "pricePerLiter",
                 additional_rate::numeric AS "additionalRate",
                 gross_amount::numeric AS "grossAmount",
                 deductions_amount::numeric AS "deductionsAmount",
                 net_amount::numeric AS "netAmount",
                 amount_paid::numeric AS "amountPaid",
                 remaining_balance::numeric AS "remainingBalance",
                 payment_status AS "paymentStatus"`,
      [
        ownerUserId,
        periodId,
        data.mccCollectorId,
        morning,
        evening,
        total,
        price,
        addRate,
        gross,
        deductions,
        net,
        paid,
        balance,
        data.paymentStatus || 'Draft',
        data.paymentMethod || null,
        data.paymentReference || null,
        data.paidAt || null,
      ]
    );
    return res.rows[0];
  },

  async recordPayrollPayment(ownerUserId, payrollId, { amountPaid, paymentMethod = 'Bank Transfer', paymentReference = '' }) {
    const cur = await query(
      `SELECT pr.id, pr.period_id AS "periodId", pr.net_amount::numeric AS "netAmount",
              pr.amount_paid::numeric AS "amountPaid"
       FROM public.mcc_collector_payroll_records pr
       WHERE pr.owner_user_id = $1 AND pr.id = $2`,
      [ownerUserId, payrollId]
    );
    if (!cur.rows.length) return null;
    const r = cur.rows[0];
    const newPaid = Number((Number(r.amountPaid) + Number(amountPaid)).toFixed(2));
    const newBalance = Number((Number(r.netAmount) - newPaid).toFixed(2));
    const newStatus = newBalance <= 0 ? 'Paid' : newPaid > 0 ? 'Partially paid' : 'Approved';

    const res = await query(
      `UPDATE public.mcc_collector_payroll_records SET
         amount_paid = $3,
         remaining_balance = $4,
         payment_status = $5,
         payment_method = $6,
         payment_reference = $7,
         paid_at = NOW(),
         updated_at = NOW()
       WHERE owner_user_id = $1 AND id = $2
       RETURNING id, period_id AS "periodId", mcc_collector_id AS "mccCollectorId",
                 amount_paid::numeric AS "amountPaid", remaining_balance::numeric AS "remainingBalance",
                 payment_status AS "paymentStatus", payment_method AS "paymentMethod",
                 payment_reference AS "paymentReference", paid_at AS "paidAt"`,
      [ownerUserId, payrollId, newPaid, newBalance, newStatus, paymentMethod, paymentReference]
    );

    // Update parent period's total_paid
    await query(
      `UPDATE public.mcc_accounting_periods SET
         total_paid = (SELECT COALESCE(SUM(amount_paid), 0) FROM public.mcc_collector_payroll_records WHERE period_id = $1 AND owner_user_id = $2),
         updated_at = NOW()
       WHERE id = $1 AND owner_user_id = $2`,
      [r.periodId, ownerUserId]
    );

    return res.rows[0];
  },

  // Audit Logs
  async recordAudit(ownerUserId, actorId, { entityType, entityId, action, reason = null, previousData = null, newData = null }) {
    const res = await query(
      `INSERT INTO public.mcc_audit_logs (
         owner_user_id, actor_id, entity_type, entity_id, action,
         reason, previous_data, new_data
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, created_at AS "createdAt"`,
      [
        ownerUserId,
        actorId,
        entityType,
        entityId,
        action,
        reason,
        previousData ? JSON.stringify(previousData) : null,
        newData ? JSON.stringify(newData) : null,
      ]
    );
    return res.rows[0];
  },

  async listAuditLogs(ownerUserId, { limit = 50 } = {}) {
    const res = await query(
      `SELECT a.id, a.entity_type AS "entityType", a.entity_id AS "entityId",
              a.action, a.reason, a.previous_data AS "previousData", a.new_data AS "newData",
              a.created_at AS "createdAt", u.name AS "actorName"
       FROM public.mcc_audit_logs a
       JOIN public.users u ON u.id = a.actor_id
       WHERE a.owner_user_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2`,
      [ownerUserId, limit]
    );
    return res.rows;
  },
};

module.exports = mccRepository;
