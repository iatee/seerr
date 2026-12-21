import type { QuotaRequestType } from '@server/constants/quotaRequest';
import type QuotaRequest from '@server/entity/QuotaRequest';
import type { PaginatedResponse } from './common';

export interface QuotaRequestResultsResponse extends PaginatedResponse {
  results: QuotaRequest[];
}

export interface QuotaRequestCountResponse {
  pending: number;
}

export interface QuotaRequestBody {
  type: QuotaRequestType;
  requestedLimit: number;
  reason?: string;
}

export interface QuotaRequestApproveBody {
  approvedLimit?: number;
}
