import type { Response } from "express";

export const sendResponse = <T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T = null as T,
  meta?: unknown,
) =>
  res.status(statusCode).json({
    success: statusCode < 400,
    statusCode,
    message,
    data,
    ...(meta === undefined ? {} : { meta }),
  });

export const sendListResponse = <T>(
  res: Response,
  items: T[] | unknown,
  resourceName: string,
) => {
  const list = Array.isArray(items) ? items : [];
  const displayName = resourceName.charAt(0).toUpperCase() + resourceName.slice(1);
  const message = list.length > 0
    ? `${displayName} fetched successfully. Data is available.`
    : `No ${resourceName} found. The data array is empty.`;
  return sendResponse(res, 200, message, list, { count: list.length });
};
