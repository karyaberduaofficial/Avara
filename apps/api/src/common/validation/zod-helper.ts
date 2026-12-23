import { HttpStatus } from '@nestjs/common';
import type { ZodType, ZodTypeDef } from 'zod';
import { AvaraException } from '../exceptions/avara.exception';

export function parseOrThrow<T>(schema: ZodType<T, ZodTypeDef, unknown>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AvaraException(
      'VALIDATION_ERROR',
      'Data input tidak valid. Periksa kembali kolom yang diisi.',
      HttpStatus.BAD_REQUEST,
      parsed.error.issues.map((issue) => ({
        field: issue.path.join('.') || undefined,
        message: issue.message,
      })),
    );
  }
  return parsed.data;
}
