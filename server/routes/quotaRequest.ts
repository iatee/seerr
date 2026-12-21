import {
  QuotaRequestStatus,
  QuotaRequestType,
} from '@server/constants/quotaRequest';
import { getRepository } from '@server/datasource';
import QuotaRequest from '@server/entity/QuotaRequest';
import { User } from '@server/entity/User';
import type {
  QuotaRequestApproveBody,
  QuotaRequestBody,
  QuotaRequestCountResponse,
  QuotaRequestResultsResponse,
} from '@server/interfaces/api/quotaRequestInterfaces';
import notificationManager, { Notification } from '@server/lib/notifications';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';

const MAX_QUOTA_LIMIT = 1000;
const MAX_REASON_LENGTH = 500;

const quotaRequestRoutes = Router();

const typeLabel = (type: QuotaRequestType): string =>
  type === QuotaRequestType.MOVIE ? 'movie' : 'season';

const getQuotaDays = (user: User, type: QuotaRequestType): number => {
  const { defaultQuotas } = getSettings().main;
  return type === QuotaRequestType.MOVIE
    ? (user.movieQuotaDays ?? defaultQuotas.movie.quotaDays ?? 0)
    : (user.tvQuotaDays ?? defaultQuotas.tv.quotaDays ?? 0);
};

const describeLimit = (
  limit: number,
  type: QuotaRequestType,
  days: number
): string =>
  `${limit} ${typeLabel(type)} request${limit === 1 ? '' : 's'}${
    days ? ` every ${days} day${days === 1 ? '' : 's'}` : ''
  }`;

const sendResolvedNotification = (quotaRequest: QuotaRequest): void => {
  const approved = quotaRequest.status === QuotaRequestStatus.APPROVED;
  const days = getQuotaDays(quotaRequest.requestedBy, quotaRequest.type);

  notificationManager.sendNotification(Notification.QUOTA_REQUEST_RESOLVED, {
    event: approved ? 'Limit Increase Approved' : 'Limit Increase Declined',
    subject: quotaRequest.requestedBy.displayName,
    message: approved
      ? `The ${typeLabel(quotaRequest.type)} request limit for ${
          quotaRequest.requestedBy.displayName
        } was raised to ${describeLimit(
          quotaRequest.approvedLimit ?? quotaRequest.requestedLimit,
          quotaRequest.type,
          days
        )}.`
      : `The request to raise the ${typeLabel(
          quotaRequest.type
        )} request limit for ${
          quotaRequest.requestedBy.displayName
        } was declined.`,
    quotaRequest,
    notifyAdmin: true,
    notifySystem: true,
    notifyUser: quotaRequest.requestedBy,
  });
};

quotaRequestRoutes.get<Record<string, string>, QuotaRequestResultsResponse>(
  '/',
  async (req, res, next) => {
    const pageSize = req.query.take ? Number(req.query.take) : 10;
    const skip = req.query.skip ? Number(req.query.skip) : 0;
    const requestedBy = req.query.requestedBy
      ? Number(req.query.requestedBy)
      : null;

    let statusFilter: QuotaRequestStatus[];
    switch (req.query.filter) {
      case 'pending':
        statusFilter = [QuotaRequestStatus.PENDING];
        break;
      case 'approved':
        statusFilter = [QuotaRequestStatus.APPROVED];
        break;
      case 'declined':
        statusFilter = [QuotaRequestStatus.DECLINED];
        break;
      default:
        statusFilter = [
          QuotaRequestStatus.PENDING,
          QuotaRequestStatus.APPROVED,
          QuotaRequestStatus.DECLINED,
        ];
    }

    let query = getRepository(QuotaRequest)
      .createQueryBuilder('quotaRequest')
      .leftJoinAndSelect('quotaRequest.requestedBy', 'requestedBy')
      .leftJoinAndSelect('quotaRequest.modifiedBy', 'modifiedBy')
      .where('quotaRequest.status IN (:...status)', { status: statusFilter });

    if (!req.user?.hasPermission(Permission.MANAGE_USERS)) {
      if (requestedBy && requestedBy !== req.user?.id) {
        return next({
          status: 403,
          message:
            'You do not have permission to view limit requests of other users.',
        });
      }
      query = query.andWhere('requestedBy.id = :id', { id: req.user?.id });
    } else if (requestedBy) {
      query = query.andWhere('requestedBy.id = :id', { id: requestedBy });
    }

    const [results, count] = await query
      .orderBy('quotaRequest.createdAt', 'DESC')
      .take(pageSize)
      .skip(skip)
      .getManyAndCount();

    return res.status(200).json({
      pageInfo: {
        pages: Math.ceil(count / pageSize),
        pageSize,
        results: count,
        page: Math.ceil(skip / pageSize) + 1,
      },
      results,
    });
  }
);

quotaRequestRoutes.get<Record<string, string>, QuotaRequestCountResponse>(
  '/count',
  isAuthenticated(Permission.MANAGE_USERS),
  async (_req, res) => {
    const pending = await getRepository(QuotaRequest).count({
      where: { status: QuotaRequestStatus.PENDING },
    });

    return res.status(200).json({ pending });
  }
);

quotaRequestRoutes.post<Record<string, string>, QuotaRequest, QuotaRequestBody>(
  '/',
  async (req, res, next) => {
    if (!req.user) {
      return next({ status: 500, message: 'User missing from request.' });
    }

    const { type, reason } = req.body;
    const requestedLimit = Number(req.body.requestedLimit);

    if (!Object.values(QuotaRequestType).includes(type)) {
      return next({ status: 400, message: 'Invalid limit request type.' });
    }

    if (
      !Number.isInteger(requestedLimit) ||
      requestedLimit < 1 ||
      requestedLimit > MAX_QUOTA_LIMIT
    ) {
      return next({
        status: 400,
        message: `The requested limit must be between 1 and ${MAX_QUOTA_LIMIT}.`,
      });
    }

    if (reason && reason.length > MAX_REASON_LENGTH) {
      return next({
        status: 400,
        message: `The reason must be at most ${MAX_REASON_LENGTH} characters.`,
      });
    }

    const quotaRequestRepository = getRepository(QuotaRequest);
    const user = await getRepository(User).findOneOrFail({
      where: { id: req.user.id },
    });
    const quota = await user.getQuota();
    const currentLimit =
      type === QuotaRequestType.MOVIE ? quota.movie.limit : quota.tv.limit;

    if (!currentLimit) {
      return next({
        status: 400,
        message: 'You do not have a request limit to raise.',
      });
    }

    if (requestedLimit <= currentLimit) {
      return next({
        status: 400,
        message: 'The requested limit must be higher than your current limit.',
      });
    }

    const existing = await quotaRequestRepository.findOne({
      where: {
        requestedBy: { id: user.id },
        type,
        status: QuotaRequestStatus.PENDING,
      },
    });

    if (existing) {
      return next({
        status: 409,
        message: 'You already have a pending limit request of this type.',
      });
    }

    const quotaRequest = new QuotaRequest({
      type,
      requestedLimit,
      currentLimit,
      reason: reason?.trim() || null,
      requestedBy: user,
    });

    await quotaRequestRepository.save(quotaRequest);

    const days = getQuotaDays(user, type);
    const extra = [
      {
        name: 'Current Limit',
        value: describeLimit(currentLimit, type, days),
      },
      {
        name: 'Requested Limit',
        value: describeLimit(requestedLimit, type, days),
      },
    ];
    if (quotaRequest.reason) {
      extra.push({ name: 'Reason', value: quotaRequest.reason });
    }

    notificationManager.sendNotification(Notification.QUOTA_REQUEST_PENDING, {
      event: 'Limit Increase Requested',
      subject: user.displayName,
      message: `${user.displayName} would like to raise their ${typeLabel(
        type
      )} request limit.`,
      quotaRequest,
      extra,
      notifyAdmin: true,
      notifySystem: true,
    });

    logger.info('User requested a higher request limit', {
      label: 'Quota Request',
      userId: user.id,
      type,
      currentLimit,
      requestedLimit,
    });

    return res.status(201).json(quotaRequest);
  }
);

quotaRequestRoutes.post<
  { quotaRequestId: string },
  QuotaRequest,
  QuotaRequestApproveBody
>(
  '/:quotaRequestId/approve',
  isAuthenticated(Permission.MANAGE_USERS),
  async (req, res, next) => {
    const quotaRequestRepository = getRepository(QuotaRequest);
    const userRepository = getRepository(User);

    const quotaRequest = await quotaRequestRepository.findOne({
      where: { id: Number(req.params.quotaRequestId) },
    });

    if (!quotaRequest) {
      return next({ status: 404, message: 'Limit request not found.' });
    }

    if (quotaRequest.status !== QuotaRequestStatus.PENDING) {
      return next({
        status: 400,
        message: 'This limit request has already been handled.',
      });
    }

    const approvedLimit =
      req.body?.approvedLimit !== undefined
        ? Number(req.body.approvedLimit)
        : quotaRequest.requestedLimit;

    if (
      !Number.isInteger(approvedLimit) ||
      approvedLimit < 1 ||
      approvedLimit > MAX_QUOTA_LIMIT
    ) {
      return next({
        status: 400,
        message: `The approved limit must be between 1 and ${MAX_QUOTA_LIMIT}.`,
      });
    }

    const user = quotaRequest.requestedBy;
    if (quotaRequest.type === QuotaRequestType.MOVIE) {
      user.movieQuotaLimit = approvedLimit;
    } else {
      user.tvQuotaLimit = approvedLimit;
    }
    await userRepository.save(user);

    quotaRequest.status = QuotaRequestStatus.APPROVED;
    quotaRequest.approvedLimit = approvedLimit;
    quotaRequest.modifiedBy = req.user;
    await quotaRequestRepository.save(quotaRequest);

    sendResolvedNotification(quotaRequest);

    return res.status(200).json(quotaRequest);
  }
);

quotaRequestRoutes.post<{ quotaRequestId: string }, QuotaRequest>(
  '/:quotaRequestId/decline',
  isAuthenticated(Permission.MANAGE_USERS),
  async (req, res, next) => {
    const quotaRequestRepository = getRepository(QuotaRequest);

    const quotaRequest = await quotaRequestRepository.findOne({
      where: { id: Number(req.params.quotaRequestId) },
    });

    if (!quotaRequest) {
      return next({ status: 404, message: 'Limit request not found.' });
    }

    if (quotaRequest.status !== QuotaRequestStatus.PENDING) {
      return next({
        status: 400,
        message: 'This limit request has already been handled.',
      });
    }

    quotaRequest.status = QuotaRequestStatus.DECLINED;
    quotaRequest.modifiedBy = req.user;
    await quotaRequestRepository.save(quotaRequest);

    sendResolvedNotification(quotaRequest);

    return res.status(200).json(quotaRequest);
  }
);

quotaRequestRoutes.delete<{ quotaRequestId: string }>(
  '/:quotaRequestId',
  async (req, res, next) => {
    const quotaRequestRepository = getRepository(QuotaRequest);

    const quotaRequest = await quotaRequestRepository.findOne({
      where: { id: Number(req.params.quotaRequestId) },
    });

    if (!quotaRequest) {
      return next({ status: 404, message: 'Limit request not found.' });
    }

    const isOwnPending =
      quotaRequest.requestedBy.id === req.user?.id &&
      quotaRequest.status === QuotaRequestStatus.PENDING;

    if (!isOwnPending && !req.user?.hasPermission(Permission.MANAGE_USERS)) {
      return next({
        status: 403,
        message: 'You do not have permission to delete this limit request.',
      });
    }

    await quotaRequestRepository.remove(quotaRequest);

    return res.status(204).send();
  }
);

export default quotaRequestRoutes;
