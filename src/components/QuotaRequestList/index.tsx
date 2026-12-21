import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useToasts from '@app/hooks/useToasts';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { CheckIcon, XMarkIcon } from '@heroicons/react/24/solid';
import {
  QuotaRequestStatus,
  QuotaRequestType,
} from '@server/constants/quotaRequest';
import type QuotaRequest from '@server/entity/QuotaRequest';
import type { QuotaRequestResultsResponse } from '@server/interfaces/api/quotaRequestInterfaces';
import axios from 'axios';
import Link from 'next/link';
import { useState } from 'react';
import { FormattedRelativeTime, useIntl } from 'react-intl';
import useSWR, { mutate } from 'swr';

const messages = defineMessages('components.QuotaRequestList', {
  title: 'Limit Requests',
  filterPending: 'Pending',
  filterAll: 'All',
  movie: 'Movies',
  tv: 'Seasons',
  limitChange: '{current} → {requested}',
  approvedAs: 'Approved: {limit}',
  declined: 'Declined',
  approve: 'Approve',
  decline: 'Decline',
  newLimit: 'New limit',
  noRequests: 'No limit requests.',
  approveSuccess: 'Raised the limit for {user} to {limit}.',
  declineSuccess: 'Declined the limit request from {user}.',
  actionFailed: 'Something went wrong while updating the limit request.',
});

const QuotaRequestItem = ({
  quotaRequest,
  onChange,
}: {
  quotaRequest: QuotaRequest;
  onChange: () => void;
}) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const [limit, setLimit] = useState<number>(quotaRequest.requestedLimit);
  const [busy, setBusy] = useState(false);
  const user = quotaRequest.requestedBy;
  const isPending = quotaRequest.status === QuotaRequestStatus.PENDING;

  const act = async (action: 'approve' | 'decline') => {
    setBusy(true);
    try {
      await axios.post(
        `/api/v1/quotaRequest/${quotaRequest.id}/${action}`,
        action === 'approve' ? { approvedLimit: Number(limit) } : {}
      );
      addToast(
        intl.formatMessage(
          action === 'approve'
            ? messages.approveSuccess
            : messages.declineSuccess,
          { user: user.displayName, limit }
        ),
        { autoDismiss: true, appearance: 'success' }
      );
      onChange();
    } catch {
      addToast(intl.formatMessage(messages.actionFailed), {
        autoDismiss: true,
        appearance: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl bg-gray-800 p-4 ring-1 ring-gray-700 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <Link href={`/users/${user.id}`} className="flex-shrink-0">
          <CachedImage
            type="avatar"
            className="h-10 w-10 rounded-full object-cover"
            src={user.avatar}
            alt=""
            width={40}
            height={40}
          />
        </Link>
        <div className="min-w-0">
          <Link
            href={`/users/${user.id}`}
            className="truncate font-semibold text-white hover:underline"
          >
            {user.displayName}
          </Link>
          <div className="text-sm text-gray-300">
            <span className="mr-2">
              {intl.formatMessage(
                quotaRequest.type === QuotaRequestType.MOVIE
                  ? messages.movie
                  : messages.tv
              )}
              :
            </span>
            <strong>
              {intl.formatMessage(messages.limitChange, {
                current: quotaRequest.currentLimit,
                requested: quotaRequest.requestedLimit,
              })}
            </strong>
            <span className="ml-3 text-gray-400">
              <FormattedRelativeTime
                value={Math.floor(
                  (new Date(quotaRequest.createdAt).getTime() - Date.now()) /
                    1000
                )}
                updateIntervalInSeconds={60}
                numeric="auto"
              />
            </span>
          </div>
          {quotaRequest.reason && (
            <div className="mt-1 break-words text-sm italic text-gray-400">
              “{quotaRequest.reason}”
            </div>
          )}
        </div>
      </div>
      {isPending ? (
        <div className="flex flex-shrink-0 items-center gap-2">
          <label className="sr-only" htmlFor={`limit-${quotaRequest.id}`}>
            {intl.formatMessage(messages.newLimit)}
          </label>
          <input
            id={`limit-${quotaRequest.id}`}
            type="number"
            min={1}
            max={1000}
            className="short w-20"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
          <Button
            buttonType="success"
            buttonSize="sm"
            disabled={busy || !limit || limit < 1}
            onClick={() => act('approve')}
          >
            <CheckIcon />
            <span>{intl.formatMessage(messages.approve)}</span>
          </Button>
          <Button
            buttonType="danger"
            buttonSize="sm"
            disabled={busy}
            onClick={() => act('decline')}
          >
            <XMarkIcon />
            <span>{intl.formatMessage(messages.decline)}</span>
          </Button>
        </div>
      ) : (
        <div className="flex flex-shrink-0 items-center gap-2">
          {quotaRequest.status === QuotaRequestStatus.APPROVED ? (
            <Badge badgeType="success">
              {intl.formatMessage(messages.approvedAs, {
                limit: quotaRequest.approvedLimit,
              })}
            </Badge>
          ) : (
            <Badge badgeType="danger">
              {intl.formatMessage(messages.declined)}
            </Badge>
          )}
          {quotaRequest.modifiedBy && (
            <span className="text-sm text-gray-400">
              {quotaRequest.modifiedBy.displayName}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

const QuotaRequestList = () => {
  const intl = useIntl();
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const key = `/api/v1/quotaRequest?filter=${filter}&take=50`;
  const {
    data,
    error,
    mutate: revalidate,
  } = useSWR<QuotaRequestResultsResponse>(key);

  const onChange = () => {
    revalidate();
    mutate('/api/v1/quotaRequest/count');
  };

  return (
    <>
      <PageTitle title={intl.formatMessage(messages.title)} />
      <div className="mb-4 flex flex-col justify-between lg:flex-row lg:items-end">
        <Header>{intl.formatMessage(messages.title)}</Header>
        <div className="mt-2 flex lg:mt-0">
          <select
            id="filter"
            name="filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'pending' | 'all')}
            className="rounded-md"
            aria-label={intl.formatMessage(messages.title)}
          >
            <option value="pending">
              {intl.formatMessage(messages.filterPending)}
            </option>
            <option value="all">
              {intl.formatMessage(messages.filterAll)}
            </option>
          </select>
        </div>
      </div>
      {!data && !error ? (
        <LoadingSpinner />
      ) : error ? (
        <div className="text-gray-400">
          {intl.formatMessage(globalMessages.error)}
        </div>
      ) : data?.results.length ? (
        <div className="flex flex-col gap-3">
          {data.results.map((quotaRequest) => (
            <QuotaRequestItem
              key={`quota-request-${quotaRequest.id}`}
              quotaRequest={quotaRequest}
              onChange={onChange}
            />
          ))}
        </div>
      ) : (
        <div className="text-gray-400">
          {intl.formatMessage(messages.noRequests)}
        </div>
      )}
    </>
  );
};

export default QuotaRequestList;
