'use client';

import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

type WorkspacePageHeaderProps = {
  eyebrow: string;
  title: string;
  description?: string;
  badge?: ReactNode;
  primaryAction?: ReactNode;
  secondaryActions?: ReactNode[];
};

export function WorkspacePageHeader({
  eyebrow,
  title,
  description,
  badge,
  primaryAction,
  secondaryActions = [],
}: WorkspacePageHeaderProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.header
      className="workspace-page-header"
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="workspace-page-heading">
        <div className="workspace-page-eyebrow-row">
          <span className="eyebrow workspace-eyebrow-pill">{eyebrow}</span>
          {badge}
        </div>
        <h1>{title}</h1>
        {description ? <p className="workspace-page-description">{description}</p> : null}
      </div>
      {(primaryAction || secondaryActions.length) ? (
        <div className="workspace-page-actions" role="group" aria-label="Page actions">
          {secondaryActions.map((action, index) => (
            <div className="workspace-secondary-action" key={`secondary-action-${index}`}>{action}</div>
          ))}
          {primaryAction}
        </div>
      ) : null}
    </motion.header>
  );
}
