import React from 'react';

export interface MCCOrgSettings {
  id: number | null;
  ownerUserId: number;
  accountingMode: 'MODE_A' | 'MODE_B';
  farmerAccountingEnabled: boolean;
  modeBActivatedAt: string | null;
  activateModeBRosterNow?: boolean;
  orgName: string;
  orgCode: string;
  district: string;
  sector: string;
  phone: string;
  email: string;
  bankName: string;
  bankAccount: string;
  managerName: string;
  baseMilkPrice: number;
  additionalRate: number;
  transportRate: number;
  deductionCategories: string[];
}

export interface MCCCollector {
  id: number;
  collectorCode: string;
  name: string;
  nationalId: string | null;
  phone: string | null;
  bankName: string | null;
  accountNumber: string | null;
  location: string | null;
  customPricePerLiter: number | null;
  customAdditionalRate: number | null;
  transportRatePerLiter: number | null;
  status: 'active' | 'inactive';
  farmerCount?: number;
  totalLiters?: number;
}

export interface MCCFarmer {
  id: number;
  mccCollectorId: number;
  farmerCode: string | null;
  name: string;
  nationalId: string | null;
  phone: string | null;
  bankName: string | null;
  accountNumber: string | null;
  status: 'active' | 'inactive';
  collectorName?: string;
  collectorCode?: string;
  totalLiters?: number;
  ejohezaAmount?: number;
}

export interface MCCDailyMilk {
  id: number;
  mccCollectorId: number;
  mccFarmerId: number | null;
  recordDate: string;
  morningLiters: number;
  eveningLiters: number;
  totalLiters: number;
  pricePerLiter: number;
  additionalRate: number;
  grossAmount: number;
  deductionsAmount: number;
  adjustmentsAmount: number;
  netAmount: number;
  status: string;
  notes: string | null;
  collectorName?: string;
  collectorCode?: string;
  farmerName?: string;
}

export interface MCCFinancial {
  id: number;
  mccCollectorId: number;
  mccFarmerId: number | null;
  recordDate: string;
  periodStart: string;
  periodEnd: string;
  category: string;
  amount: number;
  notes: string | null;
  collectorName?: string;
  collectorCode?: string;
  farmerName?: string;
}

export interface MCCPayrollRecord {
  id: number;
  periodId: number;
  mccCollectorId: number;
  collectorCode?: string;
  collectorName?: string;
  nationalId?: string;
  phone?: string;
  bankName?: string;
  accountNumber?: string;
  morningLiters: number;
  eveningLiters: number;
  totalLiters: number;
  pricePerLiter: number;
  additionalRate: number;
  grossAmount: number;
  deductionsAmount: number;
  netAmount: number;
  amountPaid: number;
  remainingBalance: number;
  paymentStatus: string;
}

export const formatRwf = (val: number | string | undefined | null) => {
  const num = Number(val || 0);
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} RWF`;
};

export const formatLiters = (val: number | string | undefined | null) => {
  const num = Number(val || 0);
  return `${num.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} L`;
};
