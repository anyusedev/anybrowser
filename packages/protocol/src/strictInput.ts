import { z } from 'zod';
import { listOf } from './browsers.ts';

export const strictInput = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape, {
    error: (issue) => (issue.code === 'unrecognized_keys' ? `Unknown argument ${listOf(issue.keys)}. It takes ${listOf(Object.keys(shape))}.` : undefined),
  });
