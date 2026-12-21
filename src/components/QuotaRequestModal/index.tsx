import Modal from '@app/components/Common/Modal';
import useToasts from '@app/hooks/useToasts';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import { QuotaRequestType } from '@server/constants/quotaRequest';
import type { QuotaStatus } from '@server/interfaces/api/userInterfaces';
import axios from 'axios';
import { Field, Formik } from 'formik';
import { useIntl } from 'react-intl';
import * as Yup from 'yup';

const messages = defineMessages('components.QuotaRequestModal', {
  titleMovie: 'Request Higher Movie Limit',
  titleTv: 'Request Higher Series Limit',
  description:
    'You can currently request <strong>{limit}</strong> {type}{days, plural, =0 {} one { every day} other { every <strong>{days}</strong> days}}. Ask for a higher limit and an administrator will review it.',
  movies: '{limit, plural, one {movie} other {movies}}',
  seasons: '{limit, plural, one {season} other {seasons}}',
  requestedLimit: 'New Limit',
  reason: 'Reason (optional)',
  reasonPlaceholder: 'Why do you need a higher limit?',
  submit: 'Send Request',
  submitting: 'Sending…',
  success: 'Your request for a higher limit was sent.',
  failed: 'Something went wrong while sending your request.',
  validationLimit: 'The new limit must be higher than {limit}',
  validationLimitMax: 'The new limit can be at most 1000',
  validationReason: 'The reason can be at most 500 characters',
});

interface QuotaRequestModalProps {
  type: QuotaRequestType;
  quota: QuotaStatus;
  onClose: () => void;
  onComplete: () => void;
}

const QuotaRequestModal = ({
  type,
  quota,
  onClose,
  onComplete,
}: QuotaRequestModalProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const currentLimit = quota.limit ?? 0;

  const schema = Yup.object().shape({
    requestedLimit: Yup.number()
      .typeError(
        intl.formatMessage(messages.validationLimit, { limit: currentLimit })
      )
      .integer()
      .moreThan(
        currentLimit,
        intl.formatMessage(messages.validationLimit, { limit: currentLimit })
      )
      .max(1000, intl.formatMessage(messages.validationLimitMax))
      .required(),
    reason: Yup.string().max(
      500,
      intl.formatMessage(messages.validationReason)
    ),
  });

  return (
    <Transition
      as="div"
      appear
      show
      enter="transition ease-in-out duration-300 transform opacity-0"
      enterFrom="opacity-0"
      enterTo="opacity-100"
      leave="transition ease-in-out duration-300 transform opacity-100"
      leaveFrom="opacity-100"
      leaveTo="opacity-0"
    >
      <Formik
        initialValues={{ requestedLimit: currentLimit * 2, reason: '' }}
        validationSchema={schema}
        onSubmit={async (values) => {
          try {
            await axios.post('/api/v1/quotaRequest', {
              type,
              requestedLimit: Number(values.requestedLimit),
              reason: values.reason || undefined,
            });
            addToast(intl.formatMessage(messages.success), {
              autoDismiss: true,
              appearance: 'success',
            });
            onComplete();
          } catch (e) {
            addToast(
              axios.isAxiosError(e) && e.response?.data?.message
                ? e.response.data.message
                : intl.formatMessage(messages.failed),
              { autoDismiss: true, appearance: 'error' }
            );
          }
        }}
      >
        {({ errors, touched, handleSubmit, isSubmitting, isValid }) => (
          <Modal
            onCancel={onClose}
            okButtonType="primary"
            okText={intl.formatMessage(
              isSubmitting ? messages.submitting : messages.submit
            )}
            okDisabled={isSubmitting || !isValid}
            onOk={() => handleSubmit()}
            title={intl.formatMessage(
              type === QuotaRequestType.MOVIE
                ? messages.titleMovie
                : messages.titleTv
            )}
          >
            <p className="mb-4">
              {intl.formatMessage(messages.description, {
                limit: currentLimit,
                days: quota.days ?? 0,
                type: intl.formatMessage(
                  type === QuotaRequestType.MOVIE
                    ? messages.movies
                    : messages.seasons,
                  { limit: currentLimit }
                ),
                strong: (msg: React.ReactNode) => <strong>{msg}</strong>,
              })}
            </p>
            <label htmlFor="requestedLimit" className="text-label">
              {intl.formatMessage(messages.requestedLimit)}
            </label>
            <div className="mb-4 mt-1">
              <Field
                id="requestedLimit"
                name="requestedLimit"
                type="number"
                min={currentLimit + 1}
                max={1000}
                className="short"
              />
              {errors.requestedLimit && touched.requestedLimit && (
                <div className="error">{errors.requestedLimit}</div>
              )}
            </div>
            <label htmlFor="reason" className="text-label">
              {intl.formatMessage(messages.reason)}
            </label>
            <div className="mt-1">
              <Field
                as="textarea"
                id="reason"
                name="reason"
                rows={3}
                maxLength={500}
                placeholder={intl.formatMessage(messages.reasonPlaceholder)}
              />
              {errors.reason && touched.reason && (
                <div className="error">{errors.reason}</div>
              )}
            </div>
          </Modal>
        )}
      </Formik>
    </Transition>
  );
};

export default QuotaRequestModal;
