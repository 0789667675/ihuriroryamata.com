const { query, getPool } = require('../postgres.js');
const { calculateFarmerPeriodAmounts } = require('../utils/mcc-farmer-period-accounting.js');
const { getAccountingDate } = require('../utils/accounting-period.js');

const defaultCategories = ['Veti', 'Ibyatsi/Feed', 'Advance', 'Umugabane', 'Mituelle', 'Other'];

const mccRepository = {
  // Settings
  async getSettings(ownerUserId) {
    const res = await query(
      `SELECT id, owner_user_id AS "ownerUserId", accounting_mode AS "accountingMode",
              farmer_accounting_enabled AS "farmerAccountingEnabled",
              mode_b_activated_at::text AS "modeBActivatedAt",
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
      modeBActivatedAt: null,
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
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT id FROM public.users WHERE id = $1 FOR UPDATE`, [ownerUserId]);
      const currentRes = await client.query(
        `SELECT accounting_mode AS "accountingMode",
                farmer_accounting_enabled AS "farmerAccountingEnabled",
                mode_b_activated_at::text AS "modeBActivatedAt"
         FROM public.mcc_organization_settings
         WHERE owner_user_id = $1
         FOR UPDATE`,
        [ownerUserId]
      );
      const current = currentRes.rows[0] || {
        accountingMode: 'MODE_A',
        farmerAccountingEnabled: false,
        modeBActivatedAt: null,
      };
      const nextMode = data.accountingMode || current.accountingMode;
      const nextModeB = nextMode === 'MODE_B' || Boolean(data.farmerAccountingEnabled);
      const currentModeB = current.accountingMode === 'MODE_B' || Boolean(current.farmerAccountingEnabled);
      let modeBActivatedAt = current.modeBActivatedAt || null;
      let activationStartedNow = false;

      if (nextModeB && !modeBActivatedAt && (!currentModeB || data.activateModeBRosterNow === true)) {
        const todayRes = await client.query(
          `SELECT (transaction_timestamp() AT TIME ZONE 'Africa/Kigali')::date::text AS today`
        );
        modeBActivatedAt = todayRes.rows[0].today;
        activationStartedNow = true;
      }

      const res = await client.query(
        `INSERT INTO public.mcc_organization_settings (
           owner_user_id, accounting_mode, farmer_accounting_enabled,
           org_name, org_code, district, sector, phone, email,
           bank_name, bank_account, manager_name,
           base_milk_price, additional_rate, transport_rate,
           deduction_categories, mode_b_activated_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::date, NOW())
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
           mode_b_activated_at = COALESCE(mcc_organization_settings.mode_b_activated_at, EXCLUDED.mode_b_activated_at),
           updated_at = NOW()
         RETURNING id, owner_user_id AS "ownerUserId", accounting_mode AS "accountingMode",
                   farmer_accounting_enabled AS "farmerAccountingEnabled",
                   mode_b_activated_at::text AS "modeBActivatedAt",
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
          nextMode,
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
          modeBActivatedAt,
        ]
      );

      if (activationStartedNow) {
        await client.query(
          `INSERT INTO public.mcc_farmer_assignments (
             owner_user_id, mcc_collector_id, mcc_farmer_id,
             effective_start, effective_end, status, created_by
           )
           SELECT f.owner_user_id, f.mcc_collector_id, f.id,
                  $2::date, NULL, 'active', $3
           FROM public.mcc_farmers f
           WHERE f.owner_user_id = $1 AND f.status = 'active'
           ON CONFLICT (owner_user_id, mcc_farmer_id)
             WHERE status = 'active' AND effective_end IS NULL
           DO NOTHING`,
          [ownerUserId, modeBActivatedAt, ownerUserId]
        );
      }

      await client.query('COMMIT');
      return res.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  // Collectors
  async listCollectors(ownerUserId, { search = '', status = '' } = {}) {
    let sql = `
      SELECT c.id, c.owner_user_id AS "ownerUserId", c.collector_code AS "collectorCode",
             c.name, c.national_id AS "nationalId", c.phone,
             c.bank_name AS "bankName", c.account_number AS "accountNumber",
             c.linked_collector_user_id AS "mccCollectorAccountUserId",
             c.location,
             c.custom_price_per_liter::numeric AS "customPricePerLiter",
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
    sql += ` ORDER BY LOWER(BTRIM(c.name)) ASC, c.id ASC`;
    const res = await query(sql, params);
    return res.rows;
  },

  async getCollectorById(ownerUserId, id) {
    const res = await query(
      `SELECT c.id, c.owner_user_id AS "ownerUserId", c.collector_code AS "collectorCode",
              c.name, c.national_id AS "nationalId", c.phone,
              c.bank_name AS "bankName", c.account_number AS "accountNumber",
              c.linked_collector_user_id AS "mccCollectorAccountUserId",
              c.location,
              c.custom_price_per_liter::numeric AS "customPricePerLiter",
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
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const linkedCollectorUserId = data.mccCollectorAccountUserId ? Number(data.mccCollectorAccountUserId) : null;
      if (linkedCollectorUserId) {
        const assignment = await client.query(
          `SELECT ca.id FROM public.collector_assignments ca
           JOIN public.users u ON u.id = ca.collector_user_id
           WHERE ca.dairy_user_id = $1 AND ca.collector_user_id = $2
             AND ca.revoked_at IS NULL AND u.account_type = 'COLLECTOR'
             AND COALESCE(u.account_status, 'active') <> 'suspended'
           FOR SHARE OF ca, u`,
          [ownerUserId, linkedCollectorUserId]
        );
        if (!assignment.rows[0]) {
          throw Object.assign(new Error('Choose an active Collector login assigned to this MCC.'), { statusCode: 409, code: 'COLLECTOR_LOGIN_NOT_ASSIGNED' });
        }
      }
      const res = await client.query(
        `INSERT INTO public.mcc_collectors (
           owner_user_id, collector_code, name, national_id, phone,
           bank_name, account_number, location,
           custom_price_per_liter, custom_additional_rate, status, linked_collector_user_id
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, owner_user_id AS "ownerUserId", collector_code AS "collectorCode",
                   name, national_id AS "nationalId", phone,
                   bank_name AS "bankName", account_number AS "accountNumber",
                   location, custom_price_per_liter::numeric AS "customPricePerLiter",
                   custom_additional_rate::numeric AS "customAdditionalRate",
                   linked_collector_user_id AS "mccCollectorAccountUserId",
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
          linkedCollectorUserId,
        ]
      );
      await client.query('COMMIT');
      return res.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async updateCollector(ownerUserId, id, data) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const currentRes = await client.query(
        `SELECT linked_collector_user_id FROM public.mcc_collectors
         WHERE owner_user_id = $1 AND id = $2 FOR UPDATE`,
        [ownerUserId, id]
      );
      if (!currentRes.rows[0]) {
        await client.query('COMMIT');
        return null;
      }
      const hasLinkedCollector = Object.prototype.hasOwnProperty.call(data, 'mccCollectorAccountUserId');
      const linkedCollectorUserId = hasLinkedCollector && data.mccCollectorAccountUserId
        ? Number(data.mccCollectorAccountUserId)
        : null;
      const linkedCollectorChanged = hasLinkedCollector
        && Number(currentRes.rows[0].linked_collector_user_id || 0) !== Number(linkedCollectorUserId || 0);
      if (linkedCollectorChanged) {
        const pending = await client.query(
          `SELECT 1 FROM public.mcc_farmer_period_registers
           WHERE owner_user_id = $1 AND mcc_collector_id = $2
             AND status IN ('Submitted', 'CollectorConfirmed')
           LIMIT 1`,
          [ownerUserId, id]
        );
        if (pending.rows[0]) {
          throw Object.assign(new Error('The review Collector cannot be changed while a register is awaiting confirmation.'), { statusCode: 409, code: 'REGISTER_REVIEW_IN_PROGRESS' });
        }
        if (linkedCollectorUserId) {
          const assignment = await client.query(
            `SELECT ca.id FROM public.collector_assignments ca
             JOIN public.users u ON u.id = ca.collector_user_id
             WHERE ca.dairy_user_id = $1 AND ca.collector_user_id = $2
               AND ca.revoked_at IS NULL AND u.account_type = 'COLLECTOR'
               AND COALESCE(u.account_status, 'active') <> 'suspended'
             FOR SHARE OF ca, u`,
            [ownerUserId, linkedCollectorUserId]
          );
          if (!assignment.rows[0]) {
            throw Object.assign(new Error('Choose an active Collector login assigned to this MCC.'), { statusCode: 409, code: 'COLLECTOR_LOGIN_NOT_ASSIGNED' });
          }
        }
      }
      const res = await client.query(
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
           ${hasLinkedCollector ? 'linked_collector_user_id = $13,' : ''}
           updated_at = NOW()
         WHERE owner_user_id = $1 AND id = $2
         RETURNING id, owner_user_id AS "ownerUserId", collector_code AS "collectorCode",
                   name, national_id AS "nationalId", phone,
                   bank_name AS "bankName", account_number AS "accountNumber",
                   location, custom_price_per_liter::numeric AS "customPricePerLiter",
                   custom_additional_rate::numeric AS "customAdditionalRate",
                   linked_collector_user_id AS "mccCollectorAccountUserId",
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
          ...(hasLinkedCollector ? [linkedCollectorUserId] : []),
        ]
      );
      await client.query('COMMIT');
      return res.rows[0] || null;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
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
  async getFarmerById(ownerUserId, id) {
    const res = await query(
      `SELECT f.id, f.owner_user_id AS "ownerUserId", f.mcc_collector_id AS "mccCollectorId",
              f.farmer_code AS "farmerCode", f.name, f.national_id AS "nationalId",
              f.phone, f.bank_name AS "bankName", f.account_number AS "accountNumber",
              f.status, f.created_at AS "createdAt", f.updated_at AS "updatedAt"
       FROM public.mcc_farmers f
       WHERE f.owner_user_id = $1 AND f.id = $2`,
      [ownerUserId, id]
    );
    return res.rows[0] || null;
  },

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
    sql += ` ORDER BY LOWER(BTRIM(f.name)) ASC, f.id ASC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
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
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT id FROM public.users WHERE id = $1 FOR UPDATE`, [ownerUserId]);
      const duplicateRes = await client.query(
        `SELECT id FROM public.mcc_farmers
         WHERE owner_user_id = $1
           AND (
             LOWER(BTRIM(name)) = LOWER(BTRIM($2))
             OR (NULLIF(BTRIM($3), '') IS NOT NULL AND LOWER(BTRIM(farmer_code)) = LOWER(BTRIM($3)))
             OR (NULLIF(BTRIM($4), '') IS NOT NULL AND national_id IS NOT NULL AND BTRIM(national_id) = BTRIM($4))
           )
         LIMIT 1`,
        [ownerUserId, data.name, data.farmerCode || null, data.nationalId || null]
      );
      if (duplicateRes.rows.length) {
        const error = new Error('A farmer with the same name, farmer code, or national ID already exists in this MCC.');
        error.statusCode = 409;
        error.code = 'DUPLICATE_MCC_FARMER';
        throw error;
      }
      const res = await client.query(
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
      const activationRes = await client.query(
        `SELECT accounting_mode AS "accountingMode",
                farmer_accounting_enabled AS "farmerAccountingEnabled",
                mode_b_activated_at::text AS "modeBActivatedAt"
         FROM public.mcc_organization_settings
         WHERE owner_user_id = $1
         FOR SHARE`,
        [ownerUserId]
      );
      const settings = activationRes.rows[0] || {};
      const modeBEnabled = settings.accountingMode === 'MODE_B' || settings.farmerAccountingEnabled;
      const modeBActivatedAt = settings.modeBActivatedAt || null;
      if (modeBEnabled && !modeBActivatedAt) {
        const error = new Error('Activate the Mode B farmer roster in MCC Settings before adding farmers.');
        error.statusCode = 409;
        error.code = 'MODE_B_ACTIVATION_REQUIRED';
        throw error;
      }
      const effectiveDate = data.effectiveDate || getAccountingDate();
      if (modeBActivatedAt && data.status !== 'inactive') {
        if (effectiveDate < modeBActivatedAt) {
          const error = new Error('Farmer assignment cannot start before Mode B activation.');
          error.statusCode = 400;
          error.code = 'MCC_ASSIGNMENT_BEFORE_MODE_B_ACTIVATION';
          throw error;
        }
        await client.query(
          `INSERT INTO public.mcc_farmer_assignments (
             owner_user_id, mcc_collector_id, mcc_farmer_id,
             effective_start, effective_end, status, created_by
           ) VALUES ($1, $2, $3, $4, NULL, 'active', $5)
           ON CONFLICT (owner_user_id, mcc_farmer_id)
             WHERE status = 'active' AND effective_end IS NULL
           DO NOTHING`,
          [ownerUserId, data.mccCollectorId, res.rows[0].id, effectiveDate, data.createdBy || null]
        );
      }
      await client.query('COMMIT');
      return res.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async updateFarmer(ownerUserId, id, data) {
    const effectiveDate = data.effectiveDate || getAccountingDate();
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT id FROM public.users WHERE id = $1 FOR SHARE`, [ownerUserId]);
      const currentRes = await client.query(
        `SELECT id, mcc_collector_id AS "mccCollectorId", status
         FROM public.mcc_farmers
         WHERE owner_user_id = $1 AND id = $2
         FOR UPDATE`,
        [ownerUserId, id]
      );
      if (!currentRes.rows.length) {
        await client.query('COMMIT');
        return null;
      }
      const current = currentRes.rows[0];
      const nextCollectorId = data.mccCollectorId === undefined
        ? Number(current.mccCollectorId)
        : Number(data.mccCollectorId);
      const nextStatus = data.status || current.status;
      const assignmentChanged = nextCollectorId !== Number(current.mccCollectorId)
        || nextStatus !== current.status;
      const activationRes = await client.query(
        `SELECT mode_b_activated_at::text AS "modeBActivatedAt"
         FROM public.mcc_organization_settings
         WHERE owner_user_id = $1
         FOR SHARE`,
        [ownerUserId]
      );
      const modeBActivatedAt = activationRes.rows[0]?.modeBActivatedAt || null;
      const assignmentTrackingEnabled = Boolean(modeBActivatedAt);
      let activeAssignment = null;
      if (assignmentChanged && assignmentTrackingEnabled) {
        if (effectiveDate < modeBActivatedAt) {
          const error = new Error('Roster changes cannot take effect before Mode B activation.');
          error.statusCode = 400;
          error.code = 'MCC_ASSIGNMENT_BEFORE_MODE_B_ACTIVATION';
          throw error;
        }
        const assignmentRes = await client.query(
          `SELECT id, effective_start::text AS "effectiveStart"
           FROM public.mcc_farmer_assignments
           WHERE owner_user_id = $1 AND mcc_farmer_id = $2
             AND effective_end IS NULL AND status = 'active'
           FOR UPDATE`,
          [ownerUserId, id]
        );
        activeAssignment = assignmentRes.rows[0] || null;
        if (activeAssignment && effectiveDate <= String(activeAssignment.effectiveStart).slice(0, 10)) {
          const error = new Error('Roster changes must take effect after the current assignment start date.');
          error.statusCode = 400;
          error.code = 'MCC_ASSIGNMENT_EFFECTIVE_DATE_INVALID';
          throw error;
        }
      }

      const res = await client.query(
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
      if (res.rows[0]) {
        if (assignmentChanged && assignmentTrackingEnabled && activeAssignment) {
          await client.query(
            `UPDATE public.mcc_farmer_assignments
             SET effective_end = $2::date - 1, status = 'inactive', updated_at = NOW()
             WHERE id = $1`,
            [activeAssignment.id, effectiveDate]
          );
        }
        if (assignmentChanged && assignmentTrackingEnabled && nextStatus === 'active') {
          await client.query(
            `INSERT INTO public.mcc_farmer_assignments (
               owner_user_id, mcc_collector_id, mcc_farmer_id,
               effective_start, effective_end, status, created_by
             ) VALUES ($1, $2, $3, $4, NULL, 'active', $5)`,
            [ownerUserId, nextCollectorId, id, effectiveDate, data.actorId || null]
          );
        }
      }
      await client.query('COMMIT');
      return res.rows[0] || null;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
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

  async listFinalizedFarmerPeriodRegisters(ownerUserId, { periodType, year, month }) {
    const res = await query(
      `SELECT r.id, r.owner_user_id AS "ownerUserId",
              r.mcc_collector_id AS "mccCollectorId", r.snapshot_data AS "snapshotData",
              r.finalized_at AS "finalizedAt", r.version,
              c.collector_code AS "collectorCode", c.name AS "collectorName"
       FROM public.mcc_farmer_period_registers r
       JOIN public.mcc_collectors c ON c.id = r.mcc_collector_id
       WHERE r.owner_user_id = $1 AND r.period_type = $2
         AND r.year = $3 AND r.month = $4 AND r.status = 'Finalized'
       ORDER BY LOWER(BTRIM(c.name)) ASC, c.id ASC`,
      [ownerUserId, periodType, year, month]
    );
    return res.rows;
  },

  async listEligibleFarmerAssignments(ownerUserId, collectorId, startDate, endDate) {
    const res = await query(
      `SELECT f.id, f.owner_user_id AS "ownerUserId",
              f.mcc_collector_id AS "mccCollectorId",
              f.farmer_code AS "farmerCode", f.name,
              f.national_id AS "nationalId", f.phone,
              f.bank_name AS "bankName", f.account_number AS "accountNumber",
              f.status
       FROM public.mcc_farmer_assignments a
       JOIN public.mcc_farmers f ON f.id = a.mcc_farmer_id
       WHERE a.owner_user_id = $1
         AND a.mcc_collector_id = $2
         AND a.effective_start <= $4::date
         AND (a.effective_end IS NULL OR a.effective_end >= $3::date)
         AND f.owner_user_id = $1
         AND (a.status = 'active' OR a.effective_end IS NOT NULL)
       ORDER BY LOWER(BTRIM(f.name)) ASC, f.id ASC`,
      [ownerUserId, collectorId, startDate, endDate]
    );
    return res.rows;
  },

  async getFarmerPeriodRegister(ownerUserId, { collectorId, periodType, year, month, startDate, endDate }) {
    const registerRes = await query(
      `SELECT r.id, r.owner_user_id AS "ownerUserId", r.period_id AS "periodId",
              r.mcc_collector_id AS "mccCollectorId", r.period_type AS "periodType",
              r.year, r.month, r.start_date::text AS "startDate", r.end_date::text AS "endDate",
              r.status, r.version, r.finalized_at AS "finalizedAt",
              r.finalized_by AS "finalizedBy", r.snapshot_data AS "snapshotData",
              r.submitted_at AS "submittedAt", r.submitted_by AS "submittedBy",
              submitter.name AS "submittedByName",
              r.collector_confirmed_at AS "collectorConfirmedAt",
              r.collector_confirmed_by AS "collectorConfirmedBy",
              reviewer.name AS "collectorConfirmedByName",
              r.finalized_at AS "managerConfirmedAt",
              finalizer.name AS "finalizedByName",
              r.created_at AS "createdAt", r.updated_at AS "updatedAt"
       FROM public.mcc_farmer_period_registers r
       LEFT JOIN public.users submitter ON submitter.id = r.submitted_by
       LEFT JOIN public.users reviewer ON reviewer.id = r.collector_confirmed_by
       LEFT JOIN public.users finalizer ON finalizer.id = r.finalized_by
       WHERE r.owner_user_id = $1 AND r.mcc_collector_id = $2
         AND r.period_type = $3 AND r.year = $4 AND r.month = $5`,
      [ownerUserId, collectorId, periodType, year, month]
    );
    const register = registerRes.rows[0] || null;
    if (!register) return null;

    const entriesRes = await query(
      `SELECT id, register_id AS "registerId", mcc_collector_id AS "mccCollectorId",
              mcc_farmer_id AS "mccFarmerId", farmer_code AS "farmerCode",
              farmer_name AS "farmerName", national_id AS "nationalId", phone,
              bank_name AS "bankName", account_number AS "accountNumber",
              milk_quantity::numeric AS "milkQuantity", milk_price::numeric AS "milkPrice",
              gross_amount::numeric AS "grossAmount", adjustments::numeric AS "adjustments",
              igipande::numeric AS "igipande", avance::numeric AS "avance",
              ibindi::numeric AS "ibindi", opening_debt::numeric AS "openingDebt",
              new_debt::numeric AS "newDebt",
              carry_forward_unpaid::numeric AS "carryForwardUnpaid",
              debt_repayment::numeric AS "debtRepayment",
              remaining_debt::numeric AS "remainingDebt",
              ejoheza::numeric AS "ejoheza", net_payable::numeric AS "netPayable",
              payment_method AS "paymentMethod", payment_reference AS "paymentReference",
              remarks, eligibility_status AS "eligibilityStatus",
              exclusion_reason AS "exclusionReason", version, updated_at AS "updatedAt"
       FROM public.mcc_farmer_period_register_entries
       WHERE register_id = $1
       ORDER BY LOWER(BTRIM(farmer_name)) ASC, mcc_farmer_id ASC`,
      [register.id]
    );
    const historyRes = await query(
      `SELECT a.action, a.actor_id AS "actorId", u.name AS "actorName",
              a.new_data->>'registerVersion' AS "registerVersion",
              a.created_at AS "createdAt"
       FROM public.mcc_audit_logs a
       JOIN public.users u ON u.id = a.actor_id
       WHERE a.owner_user_id = $1 AND a.entity_type = 'FARMER_PERIOD_REGISTER'
         AND a.entity_id = $2
       ORDER BY a.created_at ASC, a.id ASC`,
      [ownerUserId, register.id]
    );
    return { ...register, entries: entriesRes.rows, history: historyRes.rows };
  },

  async createOrUpdateFarmerPeriodRegister(ownerUserId, actorId, data) {
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const periodRes = await client.query(
        `INSERT INTO public.mcc_accounting_periods (
           owner_user_id, period_type, year, month, start_date, end_date, status
         ) VALUES ($1, $2, $3, $4, $5, $6, 'Draft')
         ON CONFLICT (owner_user_id, period_type, year, month, start_date) DO UPDATE SET
           end_date = EXCLUDED.end_date, updated_at = NOW()
         RETURNING id`,
        [ownerUserId, data.periodType, data.year, data.month, data.startDate, data.endDate]
      );
      const periodId = periodRes.rows[0].id;

      const registerRes = await client.query(
        `INSERT INTO public.mcc_farmer_period_registers (
           owner_user_id, period_id, mcc_collector_id, period_type, year, month,
           start_date, end_date, status, version
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Draft', 1)
         ON CONFLICT (owner_user_id, mcc_collector_id, period_type, year, month) DO UPDATE SET
           period_id = EXCLUDED.period_id,
           start_date = EXCLUDED.start_date,
           end_date = EXCLUDED.end_date,
           updated_at = NOW()
         RETURNING id, status, version`,
        [ownerUserId, periodId, data.collectorId, data.periodType, data.year, data.month, data.startDate, data.endDate]
      );
      const register = registerRes.rows[0];
      if (register.status === 'Finalized') {
        const error = new Error('Finalized registers cannot be edited.');
        error.statusCode = 409;
        error.code = 'FINALIZED_REGISTER_IMMUTABLE';
        throw error;
      }

      const existingRes = await client.query(
        `SELECT version FROM public.mcc_farmer_period_registers WHERE id = $1 FOR UPDATE`,
        [register.id]
      );
      const currentVersion = Number(existingRes.rows[0]?.version || 1);
      const expectedVersion = Number(data.expectedVersion || currentVersion);
      if (expectedVersion !== currentVersion) {
        const error = new Error('The register changed concurrently. Reload and retry.');
        error.statusCode = 409;
        error.code = 'STALE_REGISTER_VERSION';
        throw error;
      }

      const submittedFarmerIds = (data.entries || []).map((entry) => Number(entry.mccFarmerId));
      const deletedRes = await client.query(
        `DELETE FROM public.mcc_farmer_period_register_entries
         WHERE register_id = $1 AND mcc_farmer_id <> ALL($2::bigint[])`,
        [register.id, submittedFarmerIds]
      );
      let changed = deletedRes.rowCount > 0;
      for (const entry of data.entries || []) {
        const qty = Number(entry.milkQuantity || 0);
        const price = Number(entry.milkPrice || 0);
        const igipande = Number(entry.igipande || 0);
        const avance = Number(entry.avance || 0);
        const ibindi = Number(entry.ibindi || 0);
        const amounts = calculateFarmerPeriodAmounts({ milkQuantity: qty, milkPrice: price, igipande, avance, ibindi });
        const { grossAmount: gross, adjustments, openingDebt, newDebt, carryForwardUnpaid: carryForward,
          debtRepayment, remainingDebt, ejoheza, netPayable } = amounts;

        const existingEntry = await client.query(
          `SELECT id, farmer_code, farmer_name, national_id, phone, bank_name, account_number,
                  milk_quantity, milk_price, gross_amount, adjustments, igipande, avance, ibindi,
                  opening_debt, new_debt, carry_forward_unpaid, debt_repayment, remaining_debt,
                  ejoheza, net_payable, payment_method, payment_reference, remarks
           FROM public.mcc_farmer_period_register_entries
           WHERE register_id = $1 AND mcc_farmer_id = $2 FOR UPDATE`,
          [register.id, entry.mccFarmerId]
        );

        await client.query(
          `INSERT INTO public.mcc_farmer_period_register_entries (
             register_id, owner_user_id, mcc_collector_id, mcc_farmer_id,
             farmer_code, farmer_name, national_id, phone, bank_name, account_number,
             milk_quantity, milk_price, gross_amount, adjustments,
             igipande, avance, ibindi, opening_debt, new_debt,
             carry_forward_unpaid, debt_repayment, remaining_debt, ejoheza,
             net_payable, payment_method, payment_reference, remarks,
             eligibility_status, exclusion_reason, version
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)
           ON CONFLICT (register_id, mcc_farmer_id) DO UPDATE SET
             farmer_code = EXCLUDED.farmer_code, farmer_name = EXCLUDED.farmer_name,
             national_id = EXCLUDED.national_id, phone = EXCLUDED.phone,
             bank_name = EXCLUDED.bank_name, account_number = EXCLUDED.account_number,
             milk_quantity = EXCLUDED.milk_quantity, milk_price = EXCLUDED.milk_price,
             gross_amount = EXCLUDED.gross_amount, adjustments = EXCLUDED.adjustments,
             igipande = EXCLUDED.igipande, avance = EXCLUDED.avance, ibindi = EXCLUDED.ibindi,
             opening_debt = EXCLUDED.opening_debt, new_debt = EXCLUDED.new_debt,
             carry_forward_unpaid = EXCLUDED.carry_forward_unpaid,
             debt_repayment = EXCLUDED.debt_repayment, remaining_debt = EXCLUDED.remaining_debt,
             ejoheza = EXCLUDED.ejoheza, net_payable = EXCLUDED.net_payable,
             payment_method = EXCLUDED.payment_method, payment_reference = EXCLUDED.payment_reference,
             remarks = EXCLUDED.remarks, eligibility_status = EXCLUDED.eligibility_status,
             exclusion_reason = EXCLUDED.exclusion_reason, version = EXCLUDED.version,
             updated_at = NOW()`,
          [
            register.id, ownerUserId, data.collectorId, entry.mccFarmerId,
            entry.farmerCode || null, entry.farmerName || '', entry.nationalId || null,
            entry.phone || null, entry.bankName || null, entry.accountNumber || null,
            qty, price, gross, adjustments, igipande, avance, ibindi,
            openingDebt, newDebt, carryForward, debtRepayment, remainingDebt,
            ejoheza, netPayable, entry.paymentMethod || null,
            entry.paymentReference || null, entry.remarks || null,
            entry.eligibilityStatus || 'eligible', entry.exclusionReason || null,
            currentVersion,
          ]
        );

        if (existingEntry.rows.length) {
          const prev = existingEntry.rows[0];
          const materialChanged =
            String(prev.farmer_code || '') !== String(entry.farmerCode || '') ||
            String(prev.farmer_name || '') !== String(entry.farmerName || '') ||
            String(prev.national_id || '') !== String(entry.nationalId || '') ||
            String(prev.phone || '') !== String(entry.phone || '') ||
            String(prev.bank_name || '') !== String(entry.bankName || '') ||
            String(prev.account_number || '') !== String(entry.accountNumber || '') ||
            Number(prev.milk_quantity) !== qty || Number(prev.milk_price) !== price ||
            Number(prev.gross_amount) !== gross || Number(prev.adjustments) !== adjustments ||
            Number(prev.igipande) !== igipande || Number(prev.avance) !== avance ||
            Number(prev.ibindi) !== ibindi || Number(prev.opening_debt) !== openingDebt ||
            Number(prev.new_debt) !== newDebt || Number(prev.carry_forward_unpaid) !== carryForward ||
            Number(prev.debt_repayment) !== debtRepayment ||
            String(prev.payment_method || '') !== String(entry.paymentMethod || '') ||
            String(prev.payment_reference || '') !== String(entry.paymentReference || '') ||
            String(prev.remarks || '') !== String(entry.remarks || '');
          changed = changed || materialChanged;
        } else {
          changed = true;
        }
      }

      if (changed) {
        await client.query(
          `UPDATE public.mcc_farmer_period_registers
           SET version = version + 1, status = 'Draft',
               submitted_at = NULL, submitted_by = NULL, submitted_version = NULL,
               collector_confirmed_at = NULL, collector_confirmed_by = NULL,
               collector_confirmed_version = NULL,
               updated_at = NOW()
           WHERE id = $1`,
          [register.id]
        );
        await client.query(
          `INSERT INTO public.mcc_audit_logs (
             owner_user_id, actor_id, entity_type, entity_id, action, previous_data, new_data
           ) VALUES ($1, $2, 'FARMER_PERIOD_REGISTER', $3, $4, $5::jsonb, $6::jsonb)`,
          [
            ownerUserId,
            actorId,
            register.id,
            ['Submitted', 'CollectorConfirmed'].includes(register.status) ? 'approval_invalidated' : 'draft_saved',
            JSON.stringify({ status: register.status, registerVersion: currentVersion }),
            JSON.stringify({ status: 'Draft', registerVersion: currentVersion + 1 }),
          ]
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async submitFarmerPeriodRegister(ownerUserId, actorId, registerId, expectedVersion) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const registerResult = await client.query(
        `SELECT r.* FROM public.mcc_farmer_period_registers r
         WHERE r.id = $1 AND r.owner_user_id = $2 FOR UPDATE`,
        [registerId, ownerUserId]
      );
      const register = registerResult.rows[0];
      if (!register) {
        throw Object.assign(new Error('Farmer period register not found.'), { statusCode: 404 });
      }
      if (Number(register.version) !== Number(expectedVersion)) {
        throw Object.assign(new Error('The register changed after it was loaded. Reload it before submitting.'), { statusCode: 409, code: 'STALE_REGISTER_VERSION' });
      }
      if (Number(ownerUserId) !== Number(actorId)) {
        throw Object.assign(new Error('Only the MCC Manager can submit this register.'), { statusCode: 403 });
      }
      if (register.status !== 'Draft') {
        throw Object.assign(new Error('Only a saved draft can be submitted for Collector review.'), { statusCode: 409, code: 'INVALID_REGISTER_STATUS' });
      }
      const reviewMapping = await client.query(
        `SELECT c.linked_collector_user_id
         FROM public.mcc_collectors c
         JOIN public.collector_assignments ca
           ON ca.dairy_user_id = c.owner_user_id
          AND ca.collector_user_id = c.linked_collector_user_id
          AND ca.revoked_at IS NULL
         JOIN public.users u ON u.id = ca.collector_user_id
         WHERE c.owner_user_id = $1 AND c.id = $2
           AND c.linked_collector_user_id IS NOT NULL
           AND u.account_type = 'COLLECTOR'
           AND COALESCE(u.account_status, 'active') <> 'suspended'
         FOR UPDATE OF c, ca, u`,
        [ownerUserId, register.mcc_collector_id]
      );
      if (!reviewMapping.rows[0]) {
        throw Object.assign(new Error('Assign an active Collector login to this MCC grouping before submitting.'), { statusCode: 409, code: 'COLLECTOR_REVIEW_NOT_CONFIGURED' });
      }
      const eligibilityResult = await client.query(
        `SELECT
           (SELECT COUNT(DISTINCT a.mcc_farmer_id)::int
            FROM public.mcc_farmer_assignments a
            JOIN public.mcc_farmers f
              ON f.owner_user_id = a.owner_user_id AND f.id = a.mcc_farmer_id
            WHERE a.owner_user_id = $2 AND a.mcc_collector_id = $3
              AND a.effective_start <= $5::date
              AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
              AND (a.status = 'active' OR a.effective_end IS NOT NULL)) AS eligible_count,
           (SELECT COUNT(DISTINCT e.mcc_farmer_id)::int
            FROM public.mcc_farmer_period_register_entries e WHERE e.register_id = $1) AS entry_count,
           EXISTS (
             SELECT 1 FROM public.mcc_farmer_period_register_entries e
             WHERE e.register_id = $1 AND NOT EXISTS (
               SELECT 1 FROM public.mcc_farmer_assignments a
               WHERE a.owner_user_id = $2 AND a.mcc_collector_id = $3
                 AND a.mcc_farmer_id = e.mcc_farmer_id
                 AND a.effective_start <= $5::date
                 AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
                 AND (a.status = 'active' OR a.effective_end IS NOT NULL)
             )
           ) AS has_ineligible_entries`,
        [registerId, ownerUserId, register.mcc_collector_id, register.start_date, register.end_date]
      );
      const eligibility = eligibilityResult.rows[0];
      if (Number(eligibility.eligible_count) !== Number(eligibility.entry_count) || eligibility.has_ineligible_entries) {
        throw Object.assign(new Error('The saved register does not match the farmer roster for this period. Reload the roster and save all eligible farmers before submitting.'), { statusCode: 409, code: 'REGISTER_ROSTER_MISMATCH' });
      }
      await client.query(
        `UPDATE public.mcc_farmer_period_registers
         SET status = 'Submitted', submitted_at = NOW(), submitted_by = $2,
             submitted_version = version + 1, collector_confirmed_at = NULL,
             collector_confirmed_by = NULL, collector_confirmed_version = NULL,
             version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [registerId, actorId]
      );
      await client.query(
        `INSERT INTO public.mcc_audit_logs (
           owner_user_id, actor_id, entity_type, entity_id, action, new_data
         ) VALUES ($1, $2, 'FARMER_PERIOD_REGISTER', $3, 'submitted', $4::jsonb)`,
        [ownerUserId, actorId, registerId, JSON.stringify({ status: 'Submitted', registerVersion: Number(register.version) + 1 })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async reopenFarmerPeriodRegister(ownerUserId, actorId, registerId, expectedVersion) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const registerResult = await client.query(
        `SELECT * FROM public.mcc_farmer_period_registers
         WHERE id = $1 AND owner_user_id = $2 FOR UPDATE`,
        [registerId, ownerUserId]
      );
      const register = registerResult.rows[0];
      if (!register) throw Object.assign(new Error('Farmer period register not found.'), { statusCode: 404 });
      if (Number(register.version) !== Number(expectedVersion)) {
        throw Object.assign(new Error('The register changed after it was loaded. Reload it before reopening.'), { statusCode: 409, code: 'STALE_REGISTER_VERSION' });
      }
      if (Number(ownerUserId) !== Number(actorId)) {
        throw Object.assign(new Error('Only the MCC Manager can reopen this register.'), { statusCode: 403 });
      }
      if (!['Submitted', 'CollectorConfirmed'].includes(register.status)) {
        throw Object.assign(new Error('Only a submitted, non-finalized register can be reopened.'), { statusCode: 409, code: 'INVALID_REGISTER_STATUS' });
      }
      await client.query(
        `UPDATE public.mcc_farmer_period_registers
         SET status = 'Draft', submitted_at = NULL, submitted_by = NULL,
             submitted_version = NULL, collector_confirmed_at = NULL,
             collector_confirmed_by = NULL, collector_confirmed_version = NULL,
             version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [registerId]
      );
      await client.query(
        `INSERT INTO public.mcc_audit_logs (
           owner_user_id, actor_id, entity_type, entity_id, action, previous_data, new_data
         ) VALUES ($1, $2, 'FARMER_PERIOD_REGISTER', $3, 'approval_invalidated', $4::jsonb, $5::jsonb)`,
        [
          ownerUserId,
          actorId,
          registerId,
          JSON.stringify({ status: register.status, registerVersion: Number(register.version) }),
          JSON.stringify({ status: 'Draft', registerVersion: Number(register.version) + 1 }),
        ]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async listCollectorFarmerPeriodRegisters(collectorUserId) {
    const registersResult = await query(
      `SELECT r.id, r.owner_user_id AS "ownerUserId",
              r.mcc_collector_id AS "mccCollectorId",
              r.period_type AS "periodType", r.year, r.month,
              r.start_date::text AS "startDate", r.end_date::text AS "endDate",
              r.status, r.version, r.submitted_at AS "submittedAt",
              r.submitted_by AS "submittedBy",
              submitter.name AS "submittedByName",
              r.collector_confirmed_at AS "collectorConfirmedAt",
              r.collector_confirmed_by AS "collectorConfirmedBy",
              reviewer.name AS "collectorConfirmedByName",
              r.finalized_at AS "finalizedAt", r.finalized_by AS "finalizedBy",
              finalizer.name AS "finalizedByName",
              c.name AS "collectorName", c.collector_code AS "collectorCode"
       FROM public.mcc_farmer_period_registers r
       JOIN public.mcc_collectors c
         ON c.owner_user_id = r.owner_user_id AND c.id = r.mcc_collector_id
        AND c.linked_collector_user_id = $1
       JOIN public.collector_assignments ca
         ON ca.dairy_user_id = r.owner_user_id AND ca.collector_user_id = $1
        AND ca.revoked_at IS NULL
       JOIN public.users u ON u.id = $1 AND u.account_type = 'COLLECTOR'
        AND COALESCE(u.account_status, 'active') <> 'suspended'
       LEFT JOIN public.users submitter ON submitter.id = r.submitted_by
       LEFT JOIN public.users reviewer ON reviewer.id = r.collector_confirmed_by
       LEFT JOIN public.users finalizer ON finalizer.id = r.finalized_by
       WHERE r.status IN ('Submitted', 'CollectorConfirmed', 'Finalized')
       ORDER BY r.submitted_at DESC NULLS LAST, r.year DESC, r.month DESC, r.start_date DESC`,
      [collectorUserId]
    );
    const registers = [];
    for (const register of registersResult.rows) {
      const entriesResult = await query(
        `SELECT id, mcc_farmer_id AS "mccFarmerId", farmer_code AS "farmerCode",
                farmer_name AS "farmerName", milk_quantity::numeric AS "milkQuantity",
                milk_price::numeric AS "milkPrice", gross_amount::numeric AS "grossAmount",
                adjustments::numeric AS adjustments, igipande::numeric AS igipande,
                avance::numeric AS avance, ibindi::numeric AS ibindi,
                ejoheza::numeric AS ejoheza, net_payable::numeric AS "netPayable",
                payment_method AS "paymentMethod", payment_reference AS "paymentReference",
                remarks
         FROM public.mcc_farmer_period_register_entries
         WHERE register_id = $1 ORDER BY LOWER(BTRIM(farmer_name)), mcc_farmer_id`,
        [register.id]
      );
      const historyResult = await query(
        `SELECT a.action, a.actor_id AS "actorId", u.name AS "actorName",
                a.new_data->>'registerVersion' AS "registerVersion",
                a.created_at AS "createdAt"
         FROM public.mcc_audit_logs a
         JOIN public.users u ON u.id = a.actor_id
         WHERE a.owner_user_id = $1 AND a.entity_type = 'FARMER_PERIOD_REGISTER'
           AND a.entity_id = $2
         ORDER BY a.created_at ASC, a.id ASC`,
        [register.ownerUserId, register.id]
      );
      registers.push({ ...register, entries: entriesResult.rows, history: historyResult.rows });
    }
    return registers;
  },

  async confirmFarmerPeriodRegisterAsCollector(collectorUserId, registerId, expectedVersion) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const registerResult = await client.query(
        `SELECT r.* FROM public.mcc_farmer_period_registers r
         JOIN public.mcc_collectors c
           ON c.owner_user_id = r.owner_user_id AND c.id = r.mcc_collector_id
          AND c.linked_collector_user_id = $2
         JOIN public.collector_assignments ca
           ON ca.dairy_user_id = r.owner_user_id AND ca.collector_user_id = $2
          AND ca.revoked_at IS NULL
         JOIN public.users u ON u.id = $2 AND u.account_type = 'COLLECTOR'
          AND COALESCE(u.account_status, 'active') <> 'suspended'
         WHERE r.id = $1
         FOR UPDATE OF r, c, ca, u`,
        [registerId, collectorUserId]
      );
      const register = registerResult.rows[0];
      if (!register) {
        throw Object.assign(new Error('Submitted farmer register not found for this Collector.'), { statusCode: 404, code: 'REGISTER_NOT_ASSIGNED' });
      }
      if (Number(register.version) !== Number(expectedVersion)) {
        throw Object.assign(new Error('The register changed after it was loaded. Reload it before confirming.'), { statusCode: 409, code: 'STALE_REGISTER_VERSION' });
      }
      if (register.status !== 'Submitted') {
        throw Object.assign(new Error('Only a submitted register can be confirmed.'), { statusCode: 409, code: 'INVALID_REGISTER_STATUS' });
      }
      const eligibilityResult = await client.query(
        `SELECT
           (SELECT COUNT(DISTINCT a.mcc_farmer_id)::int
            FROM public.mcc_farmer_assignments a
            JOIN public.mcc_farmers f
              ON f.owner_user_id = a.owner_user_id AND f.id = a.mcc_farmer_id
            WHERE a.owner_user_id = $2 AND a.mcc_collector_id = $3
              AND a.effective_start <= $5::date
              AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
              AND (a.status = 'active' OR a.effective_end IS NOT NULL)) AS eligible_count,
           (SELECT COUNT(DISTINCT e.mcc_farmer_id)::int
            FROM public.mcc_farmer_period_register_entries e WHERE e.register_id = $1) AS entry_count,
           EXISTS (
             SELECT 1 FROM public.mcc_farmer_period_register_entries e
             WHERE e.register_id = $1 AND NOT EXISTS (
               SELECT 1 FROM public.mcc_farmer_assignments a
               WHERE a.owner_user_id = $2 AND a.mcc_collector_id = $3
                 AND a.mcc_farmer_id = e.mcc_farmer_id
                 AND a.effective_start <= $5::date
                 AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
                 AND (a.status = 'active' OR a.effective_end IS NOT NULL)
             )
           ) AS has_ineligible_entries`,
        [registerId, register.owner_user_id, register.mcc_collector_id, register.start_date, register.end_date]
      );
      const eligibility = eligibilityResult.rows[0];
      if (Number(eligibility.eligible_count) !== Number(eligibility.entry_count) || eligibility.has_ineligible_entries) {
        throw Object.assign(new Error('The saved register no longer matches the farmer roster for this period.'), { statusCode: 409, code: 'REGISTER_ROSTER_MISMATCH' });
      }
      await client.query(
        `UPDATE public.mcc_farmer_period_registers
         SET status = 'CollectorConfirmed', collector_confirmed_at = NOW(),
             collector_confirmed_by = $2, collector_confirmed_version = version + 1,
             version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [registerId, collectorUserId]
      );
      await client.query(
        `INSERT INTO public.mcc_audit_logs (
           owner_user_id, actor_id, entity_type, entity_id, action, new_data
         ) VALUES ($1, $2, 'FARMER_PERIOD_REGISTER', $3, 'collector_confirmed', $4::jsonb)`,
        [register.owner_user_id, collectorUserId, registerId, JSON.stringify({ status: 'CollectorConfirmed', registerVersion: Number(register.version) + 1 })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  async finalizeFarmerPeriodRegister(ownerUserId, actorId, registerId, expectedVersion) {
    const pool = getPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const regRes = await client.query(
        `SELECT * FROM public.mcc_farmer_period_registers
         WHERE id = $1 AND owner_user_id = $2 FOR UPDATE`,
        [registerId, ownerUserId]
      );
      if (!regRes.rows.length) {
        const error = new Error('Farmer period register not found.');
        error.statusCode = 404;
        throw error;
      }
      const reg = regRes.rows[0];
      if (Number(reg.version) !== Number(expectedVersion)) {
        const error = new Error('The register changed after it was loaded. Reload it before finalizing.');
        error.statusCode = 409;
        error.code = 'STALE_REGISTER_VERSION';
        throw error;
      }
      if (Number(reg.owner_user_id) !== Number(actorId)) {
        const error = new Error('Only the MCC Manager can finalize this register.');
        error.statusCode = 403;
        throw error;
      }
      if (reg.status !== 'CollectorConfirmed'
        || !reg.collector_confirmed_at
        || Number(reg.collector_confirmed_version) !== Number(reg.version)) {
        const error = new Error('The assigned Collector must confirm this register before Manager finalization.');
        error.statusCode = 409;
        error.code = 'COLLECTOR_CONFIRMATION_REQUIRED';
        throw error;
      }
      const eligibilityRes = await client.query(
        `SELECT
           (SELECT COUNT(DISTINCT a.mcc_farmer_id)::int
            FROM public.mcc_farmer_assignments a
            JOIN public.mcc_farmers f
              ON f.owner_user_id = a.owner_user_id AND f.id = a.mcc_farmer_id
            WHERE a.owner_user_id = $2
              AND a.mcc_collector_id = $3
              AND a.effective_start <= $5::date
              AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
              AND (a.status = 'active' OR a.effective_end IS NOT NULL)) AS eligible_count,
           (SELECT COUNT(DISTINCT e.mcc_farmer_id)::int
            FROM public.mcc_farmer_period_register_entries e
            WHERE e.register_id = $1) AS entry_count,
           EXISTS (
             SELECT 1
             FROM public.mcc_farmer_period_register_entries e
             WHERE e.register_id = $1
               AND NOT EXISTS (
                 SELECT 1
                 FROM public.mcc_farmer_assignments a
                 WHERE a.owner_user_id = $2
                   AND a.mcc_collector_id = $3
                   AND a.mcc_farmer_id = e.mcc_farmer_id
                   AND a.effective_start <= $5::date
                   AND (a.effective_end IS NULL OR a.effective_end >= $4::date)
                   AND (a.status = 'active' OR a.effective_end IS NOT NULL)
               )
           ) AS has_ineligible_entries`,
        [registerId, ownerUserId, reg.mcc_collector_id, reg.start_date, reg.end_date]
      );
      const eligibility = eligibilityRes.rows[0];
      if (Number(eligibility.eligible_count) !== Number(eligibility.entry_count) || eligibility.has_ineligible_entries) {
        const error = new Error('The saved register does not match the farmer roster for this period. Reload the roster and save all eligible farmers before finalizing.');
        error.statusCode = 409;
        error.code = 'REGISTER_ROSTER_MISMATCH';
        throw error;
      }
      const snapshotRes = await client.query(
        `SELECT COALESCE(jsonb_agg(e ORDER BY e.farmer_name), '[]'::jsonb) AS entries
         FROM public.mcc_farmer_period_register_entries e
         WHERE e.register_id = $1`,
        [registerId]
      );
      await client.query(
        `UPDATE public.mcc_farmer_period_registers
         SET status = 'Finalized', finalized_at = NOW(), finalized_by = $2,
             snapshot_data = $3::jsonb, version = version + 1, updated_at = NOW()
         WHERE id = $1`,
        [registerId, actorId, JSON.stringify({
          registerId,
          version: Number(reg.version) + 1,
          finalizedAt: new Date().toISOString(),
          finalizedBy: Number(actorId),
          entries: snapshotRes.rows[0].entries,
        })]
      );
      await client.query(
        `INSERT INTO public.mcc_audit_logs (
           owner_user_id, actor_id, entity_type, entity_id, action, new_data
         ) VALUES ($1, $2, 'FARMER_PERIOD_REGISTER', $3, 'manager_finalized', $4::jsonb)`,
        [ownerUserId, actorId, registerId, JSON.stringify({ status: 'Finalized', registerVersion: Number(reg.version) + 1 })]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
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
       ORDER BY LOWER(BTRIM(c.name)) ASC, c.id ASC`,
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
