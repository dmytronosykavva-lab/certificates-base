import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { config } from '../config.js';

export class HttpError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  void _next;
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        error: 'Payload Too Large',
        message: 'Розмір файлу перевищує максимально допустимий ліміт у 15 МБ.',
      });
      return;
    }
    res.status(400).json({
      error: 'Upload Error',
      message: `Помилка завантаження файлу: ${err.message}`,
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.status === 400 ? 'Bad Request' : 'Request Error',
      message: err.message,
    });
    return;
  }

  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
    res.status(400).json({
      error: 'Invalid JSON',
      message: 'Некоректний формат JSON у тілі запиту.',
    });
    return;
  }

  console.error('[server error]', err);
  res.status(500).json({
    error: 'Internal Server Error',
    message: config.isProduction
      ? 'Внутрішня помилка сервера.'
      : err instanceof Error
        ? err.message
        : 'Невідома помилка сервера.',
  });
}
