import { NextResponse } from 'next/server';

const { getAuthenticatedUser } = require('@/lib/security/authenticate.js');
const { requireAccountType } = require('@/lib/security/account-access.js');
const mccService = require('@/lib/services/mcc-service.js');
const mccPdfService = require('@/lib/services/mcc-pdf-service.js');
const mccRepository = require('@/lib/repositories/mccRepository.js');

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ message: 'Not authenticated.' }, { status: 401 });
    requireAccountType(user, 'COLLECTION_CENTER');

    const params = new URL(request.url).searchParams;
    const documentType = params.get('documentType') || 'consolidated_collector_payroll';
    const now = new Date();
    const rawYear = params.get('year');
    const rawMonth = params.get('month');
    const year = Number(params.get('year')) || now.getFullYear();
    const month = Number(params.get('month')) || (now.getMonth() + 1);
    const periodType = params.get('periodType') || 'first-half';
    const collectorId = params.get('collectorId') ? Number(params.get('collectorId')) : null;
    const farmerId = params.get('farmerId') ? Number(params.get('farmerId')) : null;
    if (documentType === 'farmer_period_register'
      && (!rawYear || !rawMonth || !params.get('periodType')
        || !Number.isInteger(Number(rawYear)) || Number(rawYear) < 2000 || Number(rawYear) > 2100
        || !Number.isInteger(Number(rawMonth)) || Number(rawMonth) < 1 || Number(rawMonth) > 12)) {
      return NextResponse.json({ message: 'A valid year, month, and 15-day period are required.' }, { status: 400 });
    }

    const org = await mccService.getSettings({ ownerUserId: user.id });

    let pdfBuffer;
    let filename = `MCC-${documentType}-${year}-${month}.pdf`;

    if (documentType === 'farmer_period_register') {
      if (!collectorId) return NextResponse.json({ message: 'collectorId is required.' }, { status: 400 });
      const register = await mccService.getFarmerPeriodRegister({
        ownerUserId: user.id,
        collectorId,
        periodType,
        year,
        month,
      });
      if (!register.id) return NextResponse.json({ message: 'Save the farmer register before exporting it.' }, { status: 409 });
      pdfBuffer = await mccPdfService.renderFarmerPeriodRegister({
        org,
        register,
        collector: register.collector,
        entries: register.entries,
      });
      const safeCode = (register.collector.collectorCode || `collector-${collectorId}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      filename = `MCC-Farmer-Register-${safeCode}-${year}-${month}-${periodType}-v${register.version}.pdf`;

    } else if (documentType === 'individual_collector_report') {
      if (!collectorId) return NextResponse.json({ message: 'collectorId is required.' }, { status: 400 });
      const reportData = await mccService.getIndividualCollectorUkweziReport({
        ownerUserId: user.id,
        collectorId,
        periodType,
        year,
        month,
      });
      pdfBuffer = await mccPdfService.renderIndividualCollectorUkweziReport({
        org: reportData.org,
        period: reportData.period,
        collector: reportData.collector,
        milkEntries: reportData.milkEntries,
        farmers: reportData.farmers,
      });
      const safeCode = (reportData.collector.collectorCode || reportData.collector.name || 'collector').replace(/[^a-zA-Z0-9_-]/g, '_');
      filename = `Ukwezi-Collector-${safeCode}-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'overall_collectors_report' || documentType === 'consolidated_collectors_report') {
      let periodSummary;
      if (periodType === 'monthly') {
        periodSummary = await mccService.getMonthlyConsolidation({
          ownerUserId: user.id,
          year,
          month,
          includeFarmers: true,
        });
      } else {
        periodSummary = await mccService.getPeriodSummary({
          ownerUserId: user.id,
          periodType,
          year,
          month,
          includeFarmers: true,
        });
      }
      pdfBuffer = await mccPdfService.renderOverallCollectorsReport({
        org,
        period: periodSummary,
        collectors: periodSummary.collectors,
        farmers: periodSummary.farmers,
      });
      filename = `MCC-Overall-Collectors-Report-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'individual_collector_payroll') {
      if (!collectorId) return NextResponse.json({ message: 'collectorId is required.' }, { status: 400 });
      const collector = await mccService.getCollector({ ownerUserId: user.id, id: collectorId });
      const periodSummary = await mccService.getPeriodSummary({ ownerUserId: user.id, periodType, year, month });
      const colData = periodSummary.collectors.find((c) => Number(c.collectorId) === Number(collectorId)) || {
        ...collector,
        totalLiters: 0,
        grossAmount: 0,
        deductionsAmount: 0,
        netAmount: 0,
      };
      const milkEntries = await mccService.listDailyMilk({
        ownerUserId: user.id,
        startDate: periodSummary.startDate,
        endDate: periodSummary.endDate,
        collectorId,
      });
      pdfBuffer = await mccPdfService.renderIndividualCollectorPayroll({
        org,
        period: periodSummary,
        collector: colData,
        milkEntries,
      });
      filename = `Payroll-${colData.collectorCode || colData.name}-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'consolidated_collector_payroll') {
      const periodSummary = await mccService.getPeriodSummary({ ownerUserId: user.id, periodType, year, month });
      pdfBuffer = await mccPdfService.renderConsolidatedCollectorPayroll({
        org,
        period: periodSummary,
        collectors: periodSummary.collectors,
      });
      filename = `Payroll-Consolidated-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'individual_farmer_statement') {
      return NextResponse.json({
        message: "Raporo z'umworozi ku giti cye ntizisohoka zonyine. Amakuru y'aborozi agaragara mu ifishi y'umucunda ashamikiyeho (Individual farmer reports are not standalone documents; farmer accounting is grouped under the collector report).",
      }, { status: 400 });

    } else if (documentType === 'collector_grouped_farmer_statement') {
      if (!collectorId) return NextResponse.json({ message: 'collectorId is required.' }, { status: 400 });
      const collector = await mccService.getCollector({ ownerUserId: user.id, id: collectorId });
      const periodSummary = await mccService.getPeriodSummary({ ownerUserId: user.id, periodType, year, month });
      const colFarmers = (periodSummary.farmers || []).filter((f) => Number(f.collectorId) === Number(collectorId));
      const colData = periodSummary.collectors.find((c) => Number(c.collectorId) === Number(collectorId)) || collector;
      pdfBuffer = await mccPdfService.renderCollectorGroupedFarmerStatement({
        org,
        period: periodSummary,
        collector: colData,
        farmers: colFarmers,
      });
      filename = `Farmers-${collector.collectorCode || collector.name}-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'consolidated_farmer_distribution') {
      let farmers = [];
      let periodSummary;
      if (periodType === 'monthly') {
        const monthly = await mccService.getMonthlyConsolidation({ ownerUserId: user.id, year, month });
        farmers = monthly.farmers || [];
        periodSummary = {
          startDate: `${year}-${String(month).padStart(2, '0')}-01`,
          endDate: `${year}-${String(month).padStart(2, '0')}-${new Date(year, month, 0).getDate()}`,
        };
      } else {
        periodSummary = await mccService.getPeriodSummary({ ownerUserId: user.id, periodType, year, month });
        farmers = periodSummary.farmers || [];
      }
      pdfBuffer = await mccPdfService.renderConsolidatedFarmerDistribution({
        org,
        period: periodSummary,
        farmers,
      });
      filename = `Farmer-Distribution-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === '15day_accounting_report') {
      const periodSummary = await mccService.getPeriodSummary({ ownerUserId: user.id, periodType, year, month });
      pdfBuffer = await mccPdfService.render15DayAccountingReport({
        org,
        period: periodSummary,
        summary: periodSummary,
      });
      filename = `MCC-15Day-Report-${year}-${month}-${periodType}.pdf`;

    } else if (documentType === 'monthly_accounting_report') {
      const monthly = await mccService.getMonthlyConsolidation({ ownerUserId: user.id, year, month });
      pdfBuffer = await mccPdfService.renderMonthlyAccountingReport({
        org,
        year,
        month,
        monthly,
      });
      filename = `MCC-Monthly-Report-${year}-${month}.pdf`;

    } else {
      return NextResponse.json({ message: `Unknown documentType: ${documentType}` }, { status: 400 });
    }

    return new NextResponse(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('[mcc/pdf error]:', error);
    return NextResponse.json({ message: error.message || 'Failed to generate PDF document.' }, { status: error.statusCode || 500 });
  }
}
