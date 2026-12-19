import { z } from 'zod';
import { env } from '../config/env.js';
import { isValidTimezone, parseTimeToMinutes } from '../services/scheduler.service.js';
import { validateUrlSyntax } from '../services/ssrf.service.js';

const timeStringSchema = z
  .string()
  .trim()
  .refine((val) => parseTimeToMinutes(val) !== null, {
    message: 'Time must be in valid 24-hour HH:mm format (00:00 to 23:59)',
  });

const urlSchema = z
  .string()
  .trim()
  .min(1, 'URL is required')
  .max(2048, 'URL cannot exceed 2048 characters')
  .superRefine((val, ctx) => {
    const check = validateUrlSyntax(val);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.reason,
      });
    }
  });

const scheduleSchema = z.object({
  startTime: timeStringSchema,
  endTime: timeStringSchema,
  timezone: z
    .string()
    .trim()
    .default('Asia/Kolkata')
    .refine((tz) => isValidTimezone(tz), {
      message: 'Invalid IANA timezone identifier',
    }),
  activeDays: z
    .array(z.number().int().min(1).max(7))
    .min(1, 'Select at least one active weekday')
    .max(7, 'At most 7 weekdays allowed')
    .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
});

export const createMonitorSchema = z.object({
  name: z.string().trim().min(1, 'Website name is required').max(100, 'Website name cannot exceed 100 characters'),
  baseUrl: urlSchema,
  targetUrl: urlSchema,
  method: z.enum(['GET', 'HEAD']).default('GET'),
  intervalMinutes: z
    .number({ invalid_type_error: 'Ping interval must be a number' })
    .int('Ping interval must be a whole number of minutes')
    .min(env.minPingIntervalMinutes, `Ping interval must be at least ${env.minPingIntervalMinutes} minute(s)`)
    .max(1440, 'Ping interval cannot exceed 1440 minutes (24 hours)'),
  schedule: scheduleSchema,
  enabled: z.boolean().default(true),
  maxRetries: z.number().int().min(0).max(5).optional(),
});

export const updateMonitorSchema = z
  .object({
    name: z.string().trim().min(1, 'Website name is required').max(100).optional(),
    baseUrl: urlSchema.optional(),
    targetUrl: urlSchema.optional(),
    method: z.enum(['GET', 'HEAD']).optional(),
    intervalMinutes: z
      .number({ invalid_type_error: 'Ping interval must be a number' })
      .int('Ping interval must be a whole number of minutes')
      .min(env.minPingIntervalMinutes, `Ping interval must be at least ${env.minPingIntervalMinutes} minute(s)`)
      .max(1440)
      .optional(),
    schedule: scheduleSchema.optional(),
    enabled: z.boolean().optional(),
    maxRetries: z.number().int().min(0).max(5).optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Provide at least one field to update',
  });

export const toggleMonitorSchema = z.object({
  enabled: z.boolean().optional(),
});

export const logsQuerySchema = z.object({
  status: z.enum(['all', 'success', 'failure', 'failed', 'timeout']).default('all'),
  range: z.enum(['24h', '7d', '30d', 'all']).default('24h'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const rangeQuerySchema = z.object({
  range: z.enum(['24h', '7d', '30d', 'all']).default('24h'),
});

export const recentActivityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(15),
  status: z.enum(['all', 'success', 'failure', 'failed', 'timeout']).default('all'),
});
