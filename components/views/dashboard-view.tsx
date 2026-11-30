'use client';

import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Milk,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { AnimatedCounter } from '@/components/ui/animated-counter';
import { MotionCard, MotionPanel, MotionScreen, MotionStagger } from '@/components/ui/motion-primitives';
import { WorkspacePageHeader } from '@/components/ui/workspace-page-header';
import type { PublicCopyKey } from '@/lib/i18n/public-copy';

type DashboardStatus = 'loading' | 'error' | 'unavailable' | 'available';

type DashboardAction = {
  id: string;
  label: string;
  icon: LucideIcon;
};

type DashboardViewProps = {
  t: (key: PublicCopyKey) => string;
  dateLabel: string;
  isCollector: boolean;
  isDairy: boolean;
  canRecordMilk: boolean;
  farmersLabel: string;
  actions: DashboardAction[];
  onNavigate: (tab: string) => void;
  onOpenOwnerIfishi: () => void;
  onRetryDaily: () => void;
  onRetryOwnerMilk: () => void;
  onRetryReport: () => void;
  onRetryUnread: () => void;
  onRetrySubscription: () => void;
  daily: {
    status: DashboardStatus;
    error: string;
    totalVolume: number;
    totalMorning: number;
    totalEvening: number;
    presentCount: number;
    totalFarmers: number;
    centerLabel: string;
    periodLabel: string;
    recentRows: Array<{ id: number; farmerName: string; center: string; totalVolume: number }>;
  };
  ownerMilk: {
    status: 'loading' | 'available' | 'missing' | 'error';
    volumeMorning: number;
    volumeEvening: number;
    validVolumeLiters: number;
  };
  milkDifference: { difference: number; higherSide: string } | null;
  accounting: {
    status: DashboardStatus;
    error: string;
    gross: number | null;
    deductions: number | null;
    net: number | null;
    payable: number | null;
  };
  alerts: { status: DashboardStatus; count: number | null };
  subscription: { status: DashboardStatus; label: string };
  formatLiters: (value: number) => string;
  formatMoney: (value: number) => string;
};

const renderState = (
  status: DashboardStatus,
  loadingLabel: string,
  unavailableLabel: string,
  error?: string,
  retryLabel?: string,
  onRetry?: () => void,
) => {
  if (status === 'loading') {
    return (
      <p className="dashboard-state" role="status">
        <span className="loading-indicator" />
        {loadingLabel}
      </p>
    );
  }
  if (status === 'error') {
    return (
      <div className="dashboard-state dashboard-state-error" role="alert">
        <span>{error || unavailableLabel}</span>
        {onRetry ? (
          <button type="button" className="button button-secondary small-button" onClick={onRetry}>
            {retryLabel}
          </button>
        ) : null}
      </div>
    );
  }
  if (status === 'unavailable') return <p className="dashboard-state">{unavailableLabel}</p>;
  return null;
};

export function DashboardView({
  t,
  dateLabel,
  isCollector,
  isDairy,
  canRecordMilk,
  farmersLabel,
  actions,
  onNavigate,
  onOpenOwnerIfishi,
  onRetryDaily,
  onRetryOwnerMilk,
  onRetryReport,
  onRetryUnread,
  onRetrySubscription,
  daily,
  ownerMilk,
  milkDifference,
  accounting,
  alerts,
  subscription,
  formatLiters,
  formatMoney,
}: DashboardViewProps) {
  const reduceMotion = useReducedMotion();
  const amountValue = (value: number | null) => value === null
    ? '—'
    : <><AnimatedCounter value={value} formatter={formatMoney} className="tabular-nums" /> RWF</>;

  const morningShare = daily.totalVolume > 0 ? Math.round((daily.totalMorning / daily.totalVolume) * 100) : 0;
  const eveningShare = daily.totalVolume > 0 ? 100 - morningShare : 0;
  const farmerCompletionRate = daily.totalFarmers > 0
    ? Math.min(100, Math.round((daily.presentCount / daily.totalFarmers) * 100))
    : 0;

  const primaryAction = canRecordMilk ? (
    <button type="button" className="button button-primary small-button" onClick={() => onNavigate('milk')}>
      <Milk size={15} aria-hidden="true" />
      {t('dashboardEnterMilk')}
    </button>
  ) : undefined;

  const secondaryActions = (isCollector || isDairy) ? [
    <button
      key="owner-ifishi"
      type="button"
      className="button button-secondary small-button"
      onClick={onOpenOwnerIfishi}
    >
      <BookOpen size={15} aria-hidden="true" />
      {t('ownerIfishiEnter')}
    </button>,
  ] : [];

  return (
    <MotionScreen className="dashboard-view collector-dashboard-shell">
      <div className="collector-hero-card">
        <WorkspacePageHeader
          eyebrow={t('dashboardToday')}
          title={t('navDashboard')}
          description={dateLabel}
          badge={daily.centerLabel ? (
            <span className="collector-context-badge">{daily.centerLabel}</span>
          ) : undefined}
          primaryAction={primaryAction}
          secondaryActions={secondaryActions}
        />
        {(daily.centerLabel || daily.periodLabel) ? (
          <div className="dashboard-context-row collector-hero-context">
            {daily.centerLabel ? <span><b>{t('dashboardCenter')}</b>{daily.centerLabel}</span> : null}
            {daily.periodLabel ? (
              <span>
                <CalendarDays size={13} aria-hidden="true" />
                <b>{t('dashboardPeriod')}</b>
                {daily.periodLabel}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Primary KPI Grid */}
      <MotionStagger className="collector-kpi-grid" aria-label={t('dashboardToday')}>
        {/* KPI 1: Today's Recorded Milk Volume */}
        <MotionCard className="collector-kpi-card collector-kpi-primary" interactive>
          <div className="collector-kpi-head">
            <div>
              <span className="collector-kpi-eyebrow">{t('dashboardToday')}</span>
              <h2 id="dashboard-milk-title" className="collector-kpi-title">{t('navMilk')}</h2>
            </div>
            <span className="collector-kpi-icon">
              <Milk size={18} aria-hidden="true" />
            </span>
          </div>
          {daily.status === 'available' ? (
            <>
              <div className="dashboard-volume collector-kpi-hero-number">
                <strong><AnimatedCounter value={daily.totalVolume} formatter={formatLiters} className="tabular-nums" /></strong>
                <span>L</span>
              </div>
              <div className="collector-split-meter" aria-hidden="true">
                <div className="collector-split-morning" style={{ width: `${morningShare}%` }} />
                <div className="collector-split-evening" style={{ width: `${eveningShare}%` }} />
              </div>
              <div className="dashboard-split collector-split-compact">
                <div>
                  <span>{t('dashboardMorning')}</span>
                  <b><AnimatedCounter value={daily.totalMorning} formatter={formatLiters} className="tabular-nums" /> L</b>
                </div>
                <div>
                  <span>{t('dashboardEvening')}</span>
                  <b><AnimatedCounter value={daily.totalEvening} formatter={formatLiters} className="tabular-nums" /> L</b>
                </div>
              </div>
            </>
          ) : (
            renderState(daily.status, t('dashboardLoading'), daily.error || t('dashboardNoCenter'), daily.error, t('tryAgain'), onRetryDaily)
          )}
        </MotionCard>

        {/* KPI 2: Present Farmers & Completion Rate */}
        <MotionCard className="collector-kpi-card" interactive>
          <button
            type="button"
            className="collector-kpi-button"
            onClick={() => onNavigate('farmers')}
            disabled={daily.status !== 'available'}
          >
            <div className="collector-kpi-head">
              <div>
                <span className="collector-kpi-eyebrow">{t('navFarmers')}</span>
                <span className="collector-kpi-label">{farmersLabel}</span>
              </div>
              <span className="collector-kpi-icon">
                <Users size={18} aria-hidden="true" />
              </span>
            </div>
            <div className="collector-kpi-figure">
              {daily.status === 'available' ? (
                <span className="tabular-nums">
                  <AnimatedCounter value={daily.presentCount} /> / <AnimatedCounter value={daily.totalFarmers} />
                </span>
              ) : daily.status === 'loading' ? t('dashboardLoading') : '—'}
            </div>
            {daily.status === 'available' ? (
              <div className="collector-progress-wrap">
                <div className="collector-progress-track">
                  <div className="collector-progress-fill" style={{ width: `${farmerCompletionRate}%` }} />
                </div>
                <small>{farmerCompletionRate}%</small>
              </div>
            ) : null}
          </button>
        </MotionCard>

        {/* KPI 3: Alerts & Operational Attention */}
        <MotionCard className="collector-kpi-card" interactive>
          <button
            type="button"
            className="collector-kpi-button"
            onClick={() => onNavigate('notifications')}
            disabled={alerts.status !== 'available'}
          >
            <div className="collector-kpi-head">
              <div>
                <span className="collector-kpi-eyebrow">{t('dashboardAttention')}</span>
                <span className="collector-kpi-label">{t('dashboardUnread')}</span>
              </div>
              <span className={`collector-kpi-icon${(alerts.count ?? 0) > 0 ? ' is-alert' : ' is-clear'}`}>
                {(alerts.count ?? 0) > 0 ? <Bell size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
              </span>
            </div>
            <div className="collector-kpi-figure">
              {alerts.status === 'available' ? (
                <AnimatedCounter value={alerts.count} fallback="—" className="tabular-nums" />
              ) : alerts.status === 'loading' ? t('dashboardLoading') : '—'}
            </div>
            <small className="collector-kpi-footnote">
              {alerts.status === 'available'
                ? ((alerts.count ?? 0) > 0 ? t('dashboardUnreadSummary') : t('dashboardNoUnread'))
                : t('dashboardUnavailable')}
            </small>
          </button>
        </MotionCard>

        {/* KPI 4: Owner Reconciliation / Payable Highlight */}
        <MotionCard className="collector-kpi-card collector-kpi-highlight" interactive>
          <div className="collector-kpi-head">
            <div>
              <span className="collector-kpi-eyebrow">{t('dashboardPeriod')}</span>
              <span className="collector-kpi-label">{isCollector ? t('dashboardPayable') : t('dashboardNet')}</span>
            </div>
            <span className="collector-kpi-icon is-highlight">
              <Wallet size={18} aria-hidden="true" />
            </span>
          </div>
          <div className="collector-kpi-figure is-highlight">
            {accounting.status === 'available'
              ? (isCollector ? amountValue(accounting.payable) : amountValue(accounting.net))
              : accounting.status === 'loading' ? t('dashboardLoading') : '—'}
          </div>
          <button
            type="button"
            className="dashboard-text-link collector-kpi-action"
            onClick={() => onNavigate('ukwezi')}
          >
            <span>{t('dashboardUkwezi')}</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </MotionCard>
      </MotionStagger>

      {/* Collector Owner vs Farmer Daily Reconciliation Strip */}
      {isCollector && daily.status === 'available' && (
        <MotionPanel className="panel collector-reconciliation-banner" aria-label={t('dashboardMilkComparison')}>
          <div className="collector-reconciliation-head">
            <div>
              <span className="eyebrow">{t('ownerIfishiTitle')}</span>
              <h3>{t('dashboardMilkComparison')}</h3>
            </div>
            <button type="button" className="button button-secondary small-button" onClick={onOpenOwnerIfishi}>
              <BookOpen size={14} aria-hidden="true" />
              {t('ownerIfishiEnter')}
            </button>
          </div>
          {ownerMilk.status === 'loading' ? (
            <p className="muted-note" role="status">{t('dashboardComparisonLoading')}</p>
          ) : (
            <div className="dashboard-milk-reconciliation collector-reconciliation-grid">
              <div>
                <span>{t('dashboardFarmerMilk')}</span>
                <b><AnimatedCounter value={daily.totalVolume} formatter={formatLiters} className="tabular-nums" /> L</b>
              </div>
              <div>
                <span>{t('dashboardOwnerMilk')}</span>
                <b>
                  {ownerMilk.status === 'available'
                    ? <><AnimatedCounter value={ownerMilk.validVolumeLiters} formatter={formatLiters} className="tabular-nums" /> L</>
                    : '—'}
                </b>
              </div>
              <div className={milkDifference ? (milkDifference.difference === 0 ? 'is-balanced' : 'is-variance') : undefined}>
                <span>{t('dashboardMilkDifference')}</span>
                <b>{milkDifference ? `${milkDifference.difference > 0 ? '+' : ''}${formatLiters(milkDifference.difference)} L` : '—'}</b>
              </div>
              {ownerMilk.status === 'available' && milkDifference ? (
                <small>
                  {t(milkDifference.higherSide === 'owner' ? 'dashboardOwnerHigher' : milkDifference.higherSide === 'farmers' ? 'dashboardFarmersHigher' : 'dashboardMilkEqual')}
                  {' · '}
                  {t('dashboardMorning')} {formatLiters(ownerMilk.volumeMorning)} L
                  {' · '}
                  {t('dashboardEvening')} {formatLiters(ownerMilk.volumeEvening)} L
                </small>
              ) : null}
              {ownerMilk.status === 'missing' ? <p className="muted-note">{t('dashboardOwnerMilkMissing')}</p> : null}
              {ownerMilk.status === 'error' ? (
                <div className="dashboard-reconciliation-error" role="alert">
                  <p>{t('dashboardComparisonError')}</p>
                  <button type="button" className="button button-secondary small-button" onClick={onRetryOwnerMilk}>
                    {t('tryAgain')}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </MotionPanel>
      )}

      {/* Lower Two-Column Workspace */}
      <section className="dashboard-lower collector-dashboard-lower">
        <div className="collector-dashboard-main-col">
          {/* Quick Actions Card */}
          <MotionPanel className="dashboard-quick panel collector-actions-panel" aria-labelledby="dashboard-actions-title">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{t('workspace')}</span>
                <h2 id="dashboard-actions-title">{t('dashboardActions')}</h2>
              </div>
              <ArrowUpRight size={19} aria-hidden="true" />
            </div>
            {actions.length ? (
              <div className="dashboard-action-list collector-action-grid">
                {actions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <motion.button
                      type="button"
                      key={action.id}
                      onClick={() => onNavigate(action.id)}
                      whileHover={reduceMotion ? undefined : { y: -2 }}
                      whileTap={reduceMotion ? undefined : { scale: 0.985 }}
                      transition={{ duration: 0.14 }}
                    >
                      <span className="collector-action-icon">
                        <Icon size={17} aria-hidden="true" />
                      </span>
                      <span className="collector-action-label">{action.label}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </motion.button>
                  );
                })}
              </div>
            ) : (
              <p className="dashboard-state">{t('dashboardNoActions')}</p>
            )}
          </MotionPanel>

          {/* Recent Daily Milk Activity */}
          <MotionPanel className="panel dashboard-activity" delay={0.05} aria-labelledby="dashboard-recent-title">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{t('dashboardToday')}</span>
                <h2 id="dashboard-recent-title">{t('dashboardRecent')}</h2>
              </div>
              <button type="button" className="dashboard-text-link" onClick={() => onNavigate('milk')}>
                {t('navMilk')} <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            {daily.status !== 'available'
              ? renderState(daily.status, t('dashboardLoading'), daily.error || t('dashboardNoCenter'), daily.error, t('tryAgain'), onRetryDaily)
              : daily.recentRows.length ? (
                <div className="dashboard-activity-list">
                  {daily.recentRows.map((row) => (
                    <div className="dashboard-activity-row" key={row.id}>
                      <span className="dashboard-activity-icon">
                        <Milk size={16} aria-hidden="true" />
                      </span>
                      <div>
                        <b>{row.farmerName}</b>
                        <small>{row.center}</small>
                      </div>
                      <strong>{formatLiters(row.totalVolume)} L</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="dashboard-empty-state">
                  <Milk size={18} aria-hidden="true" />
                  <p>{t('dashboardNoActivity')}</p>
                </div>
              )}
          </MotionPanel>
        </div>

        <div className="dashboard-side">
          {/* 15-Day Accounting Summary */}
          <MotionPanel className="panel dashboard-accounting" delay={0.06} aria-labelledby="dashboard-accounting-title">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{t('dashboardPeriod')}</span>
                <h2 id="dashboard-accounting-title">{t('dashboardAccounting')}</h2>
              </div>
              <Wallet size={19} aria-hidden="true" />
            </div>
            {accounting.status !== 'available'
              ? renderState(accounting.status, t('dashboardLoading'), t('dashboardUnavailable'), accounting.error || t('dashboardUnavailable'), t('tryAgain'), onRetryReport)
              : (
                <dl className="collector-accounting-dl">
                  <div><dt>{t('reportsGross')}</dt><dd>{amountValue(accounting.gross)}</dd></div>
                  <div><dt>{t('dashboardDeductions')}</dt><dd>{amountValue(accounting.deductions)}</dd></div>
                  <div><dt>{t('dashboardNet')}</dt><dd>{amountValue(accounting.net)}</dd></div>
                  {isCollector ? (
                    <div className="is-payable">
                      <dt>{t('dashboardPayable')}</dt>
                      <dd>{accounting.payable === null ? '—' : <><AnimatedCounter value={accounting.payable} formatter={formatMoney} className="tabular-nums" /> RWF</>}</dd>
                    </div>
                  ) : null}
                </dl>
              )}
          </MotionPanel>

          {/* Unread Alerts Details */}
          <MotionPanel className="panel dashboard-attention" delay={0.09} aria-labelledby="dashboard-attention-title">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{t('dashboardAttention')}</span>
                <h2 id="dashboard-attention-title">{t('dashboardUnread')}</h2>
              </div>
              <Bell size={19} aria-hidden="true" />
            </div>
            {alerts.status === 'loading'
              ? renderState('loading', t('dashboardLoading'), t('dashboardUnavailable'))
              : alerts.status === 'error'
                ? renderState('error', t('dashboardLoading'), t('dashboardUnavailable'), t('dashboardUnavailable'), t('tryAgain'), onRetryUnread)
                : alerts.count ? (
                  <div className="dashboard-attention-summary">
                    <b><AnimatedCounter value={alerts.count} className="tabular-nums" /></b>
                    <span>{t('dashboardUnreadSummary')}</span>
                    <button type="button" className="button button-secondary small-button" onClick={() => onNavigate('notifications')}>
                      {t('dashboardOpenAlerts')} <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="dashboard-empty-state">
                    <span className="dashboard-attention-clear"><Bell size={16} aria-hidden="true" /></span>
                    <p>{t('dashboardNoUnread')}</p>
                  </div>
                )}
          </MotionPanel>

          {/* Subscription Link */}
          <MotionPanel delay={0.12}>
            {subscription.status === 'available' ? (
              <button type="button" className="panel dashboard-subscription" onClick={() => onNavigate('billing')}>
                <span>
                  <span className="eyebrow">{t('dashboardSubscription')}</span>
                  <b>{subscription.label}</b>
                </span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>
            ) : (
              <div className="panel dashboard-subscription dashboard-subscription-state">
                <span>
                  <span className="eyebrow">{t('dashboardSubscription')}</span>
                  <small>{subscription.status === 'loading' ? t('dashboardLoading') : t('dashboardUnavailable')}</small>
                </span>
                {subscription.status === 'error' ? (
                  <button type="button" className="button button-secondary small-button" onClick={onRetrySubscription}>
                    {t('tryAgain')}
                  </button>
                ) : null}
              </div>
            )}
          </MotionPanel>
        </div>
      </section>
    </MotionScreen>
  );
}
