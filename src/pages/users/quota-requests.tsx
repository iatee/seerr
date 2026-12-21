import QuotaRequestList from '@app/components/QuotaRequestList';
import useRouteGuard from '@app/hooks/useRouteGuard';
import { Permission } from '@app/hooks/useUser';
import type { NextPage } from 'next';

const QuotaRequestsPage: NextPage = () => {
  useRouteGuard(Permission.MANAGE_USERS);
  return <QuotaRequestList />;
};

export default QuotaRequestsPage;
