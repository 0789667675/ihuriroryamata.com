'use client';

import type { ReactNode } from 'react';
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export interface MotionScreenProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  className?: string;
}

/**
 * Smooth screen/tab container entrance respecting reduced motion preferences.
 */
export function MotionScreen({ children, className = '', ...rest }: MotionScreenProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT_EXPO }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export interface MotionStaggerProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  className?: string;
  staggerDelay?: number;
}

/**
 * Staggers child MotionItem cards for KPI grids and executive dashboards.
 */
export function MotionStagger({
  children,
  className = '',
  staggerDelay = 0.04,
  ...rest
}: MotionStaggerProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : 'hidden'}
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: reduceMotion ? 0 : staggerDelay,
          },
        },
      }}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export interface MotionCardProps extends HTMLMotionProps<'div'> {
  children: ReactNode;
  className?: string;
  interactive?: boolean;
}

/**
 * Animated KPI or content card with gentle lift on pointer hover.
 */
export function MotionCard({
  children,
  className = '',
  interactive = true,
  ...rest
}: MotionCardProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={{
        hidden: reduceMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 10 },
        visible: {
          opacity: 1,
          y: 0,
          transition: reduceMotion ? { duration: 0 } : { duration: 0.22, ease: EASE_OUT_EXPO },
        },
      }}
      whileHover={!reduceMotion && interactive ? { y: -2, transition: { duration: 0.16 } } : undefined}
      {...rest}
    >
      {children}
    </motion.div>
  );
}

export interface MotionPanelProps extends HTMLMotionProps<'section'> {
  children: ReactNode;
  className?: string;
  delay?: number;
}

export function MotionPanel({
  children,
  className = '',
  delay = 0,
  ...rest
}: MotionPanelProps) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.22, delay, ease: EASE_OUT_EXPO }}
      {...rest}
    >
      {children}
    </motion.section>
  );
}
